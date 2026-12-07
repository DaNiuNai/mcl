import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileUnder, libraryFiles, safeId } from './game-metadata'
import type { CatalogVersion, Download, Version } from './game-metadata'

const manifestUrl = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
type ManifestEntry = CatalogVersion & Download
let catalogCache: { entries: ManifestEntry[]; at: number } | undefined

export interface InstallProgress {
  stage: string
  completed: number
  total: number
}

export type Progress = (progress: InstallProgress) => void

function secureUrl(value: string): URL {
  const url = new URL(value)
  // Some historic Mojang manifests still refer to their public CDNs using HTTP.
  if (url.protocol === 'http:' && /(^|\.)(minecraft\.net|mojang\.com)$/.test(url.hostname))
    url.protocol = 'https:'
  if (url.protocol !== 'https:') throw new Error('下载地址必须使用 HTTPS')
  return url
}

export async function request(url: string, signal?: AbortSignal): Promise<Response> {
  const timeout = AbortSignal.timeout(120000)
  const res = await fetch(secureUrl(url), {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  })
  if (!res.ok) {
    await res.body?.cancel()
    throw new Error('下载请求失败（HTTP ' + res.status + '）：' + new URL(url).hostname)
  }
  return res
}

async function manifest(signal?: AbortSignal): Promise<ManifestEntry[]> {
  if (catalogCache && Date.now() - catalogCache.at < 300000) return catalogCache.entries
  const data = (await (await request(manifestUrl, signal)).json()) as { versions: ManifestEntry[] }
  if (!Array.isArray(data.versions) || !data.versions.length) throw new Error('官方版本清单为空')
  catalogCache = { entries: data.versions, at: Date.now() }
  return data.versions
}

export async function listCatalog(signal?: AbortSignal): Promise<CatalogVersion[]> {
  return (await manifest(signal)).map(({ id, type, releaseTime }) => ({ id, type, releaseTime }))
}

export function checkHash(bytes: Buffer, hash?: string): void {
  if (!hash || createHash('sha1').update(bytes).digest('hex') !== hash) {
    throw new Error('版本描述文件的 SHA-1 校验失败')
  }
}

export async function matches(path: string, expected: Download): Promise<boolean> {
  try {
    const info = await stat(path)
    if (
      !info.isFile() ||
      (info.size === 0 && expected.size !== 0) ||
      (expected.size !== undefined && info.size !== expected.size)
    )
      return false
    if (!expected.sha1) return true
    const hash = createHash('sha1')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    return hash.digest('hex') === expected.sha1
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function* responseChunks(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader()
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) return
      yield chunk.value
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

interface Job {
  path: string
  download: Download
}

export async function obtain({ path, download }: Job, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  if (await matches(path, download)) return
  await mkdir(dirname(path), { recursive: true })
  const temp = path + '.' + randomUUID() + '.part'
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await request(download.url, signal)
      if (!res.body) throw new Error('下载响应为空')
      const digest = createHash('sha1')
      let size = 0
      const verify = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          size += chunk.length
          if (download.size !== undefined && size > download.size)
            return done(new Error('下载数据超出声明大小'))
          digest.update(chunk)
          done(null, chunk)
        }
      })
      await pipeline(responseChunks(res.body), verify, createWriteStream(temp, { flags: 'wx' }), {
        signal
      })
      if (
        (!size && download.size !== 0) ||
        (download.size !== undefined && download.size !== size) ||
        (download.sha1 && download.sha1 !== digest.digest('hex'))
      )
        throw new Error('文件校验失败')
      signal?.throwIfAborted()
      await rename(temp, path)
      return
    } catch (error) {
      await rm(temp, { force: true })
      signal?.throwIfAborted()
      if (attempt >= 1)
        throw new Error(
          '无法获取 ' +
            basename(path) +
            '：' +
            (error instanceof Error ? error.message : String(error)),
          { cause: error }
        )
    }
  }
}

export async function batch<T>(
  items: T[],
  stage: string,
  progress: Progress,
  work: (item: T, signal: AbortSignal) => Promise<void>,
  signal?: AbortSignal
): Promise<void> {
  const controller = new AbortController()
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
  let next = 0
  let done = 0
  let last = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      combined.throwIfAborted()
      const item = items[next++]
      try {
        await work(item, combined)
      } catch (error) {
        if (!controller.signal.aborted) controller.abort(error)
        throw error
      }
      done++
      if (done === items.length || Date.now() - last >= 100) {
        last = Date.now()
        progress({ stage, completed: done, total: items.length })
      }
    }
  }
  progress({ stage, completed: 0, total: items.length })
  const workers = await Promise.allSettled(
    Array.from({ length: Math.min(10, items.length) }, worker)
  )
  combined.throwIfAborted()
  for (const result of workers) if (result.status === 'rejected') throw result.reason
}

function uniqueJobs(jobs: Job[]): Job[] {
  return [...new Map(jobs.map((job) => [job.path, job])).values()]
}

async function storeProfile(
  root: string,
  id: string,
  data: Buffer,
  signal?: AbortSignal
): Promise<void> {
  const folder = join(root, 'versions', safeId(id))
  await mkdir(folder, { recursive: true })
  const path = join(folder, id + '.json')
  const temp = path + '.' + randomUUID() + '.part'
  try {
    await writeFile(temp, data, { flag: 'wx', signal })
    signal?.throwIfAborted()
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}

export async function installVersion(
  root: string,
  id: string,
  progress: Progress,
  signal?: AbortSignal
): Promise<void> {
  safeId(id)
  progress({ stage: '读取版本清单', completed: 0, total: 1 })
  const entry = (await manifest(signal)).find((item) => item.id === id)
  if (!entry) throw new Error('官方版本清单中未找到 ' + id)
  const bytes = Buffer.from(await (await request(entry.url, signal)).arrayBuffer())
  checkHash(bytes, entry.sha1)
  const v: Version = JSON.parse(bytes.toString('utf8'))
  if (v.id !== id || !v.mainClass || !v.downloads?.client || !v.assetIndex)
    throw new Error('版本描述文件缺少安装信息')
  const jobs: Job[] = libraryFiles(join(root, 'libraries'), v.libraries)
  jobs.unshift({ path: join(root, 'versions', id, id + '.jar'), download: v.downloads.client })
  const logFile = v.logging?.client?.file
  if (logFile)
    jobs.push({ path: join(root, 'assets', 'log_configs', safeId(logFile.id)), download: logFile })
  const indexPath = join(root, 'assets', 'indexes', safeId(v.assetIndex.id) + '.json')
  jobs.push({ path: indexPath, download: v.assetIndex })
  await batch(uniqueJobs(jobs), '下载游戏与依赖库', progress, obtain, signal)
  const index: {
    objects: Record<string, { hash: string; size: number }>
    virtual?: boolean
    map_to_resources?: boolean
  } = JSON.parse(await readFile(indexPath, 'utf8'))
  if (!index.objects || typeof index.objects !== 'object') throw new Error('资源索引格式无效')
  const assets = Object.entries(index.objects).map(([name, { hash, size }]) => {
    if (!/^[a-f0-9]{40}$/.test(hash)) throw new Error('资源哈希无效：' + name)
    const relative = hash.slice(0, 2) + '/' + hash
    return {
      name,
      path: fileUnder(join(root, 'assets', 'objects'), relative),
      download: { url: 'https://resources.download.minecraft.net/' + relative, sha1: hash, size }
    }
  })
  await batch(uniqueJobs(assets), '下载游戏资源', progress, obtain, signal)
  if (index.virtual || index.map_to_resources) {
    const dirs: string[] = []
    if (index.virtual) dirs.push(join(root, 'assets', 'virtual', v.assetIndex.id))
    if (index.map_to_resources) dirs.push(join(root, 'resources'))
    await batch(
      assets,
      '整理旧版资源',
      progress,
      async (asset) => {
        for (const dir of dirs) {
          const target = fileUnder(dir, asset.name)
          await mkdir(dirname(target), { recursive: true })
          await copyFile(asset.path, target)
        }
      },
      signal
    )
  }
  await storeProfile(root, id, bytes, signal)
  progress({ stage: '安装完成', completed: 1, total: 1 })
}

export async function installFabric(
  root: string,
  gameVersion: string,
  progress: Progress,
  signal?: AbortSignal,
  loaderVersion?: string
): Promise<string> {
  safeId(gameVersion)
  progress({ stage: '查询 Fabric Loader', completed: 0, total: 1 })
  const prefix = 'https://meta.fabricmc.net/v2/versions/loader/' + encodeURIComponent(gameVersion)
  const entries = (await (await request(prefix, signal)).json()) as {
    loader: { stable: boolean; version: string }
  }[]
  const loader = entries.find((entry) =>
    loaderVersion ? entry.loader.version === loaderVersion : entry.loader.stable
  )?.loader.version
  if (!loader)
    throw new Error(
      loaderVersion
        ? '该 Minecraft 版本没有 Fabric Loader ' + loaderVersion
        : '此游戏版本没有稳定版 Fabric Loader'
    )
  const bytes = Buffer.from(
    await (
      await request(prefix + '/' + encodeURIComponent(loader) + '/profile/json', signal)
    ).arrayBuffer()
  )
  return installLoaderProfile(root, gameVersion, 'Fabric', bytes, progress, signal)
}

export async function installLoaderProfile(
  root: string,
  gameVersion: string,
  loaderName: 'Fabric' | 'Quilt',
  bytes: Buffer,
  progress: Progress,
  signal?: AbortSignal
): Promise<string> {
  const profile: Version = JSON.parse(bytes.toString('utf8'))
  if (profile.inheritsFrom !== gameVersion || !profile.mainClass || !profile.libraries?.length)
    throw new Error(loaderName + ' 安装描述无效')
  const id = safeId(profile.id)
  await installVersion(
    root,
    gameVersion,
    (p) => {
      if (p.stage !== '安装完成') progress(p)
    },
    signal
  )
  const libraries = libraryFiles(join(root, 'libraries'), profile.libraries)
  // Loader profiles use Maven coordinates. Verify jars against their published checksums.
  await batch(
    uniqueJobs(libraries),
    '安装 ' + loaderName + ' Loader',
    progress,
    async (job, active) => {
      if (!job.download.sha1) {
        const checksum = (await (await request(job.download.url + '.sha1', active)).text())
          .trim()
          .split(/\s+/)[0]
        if (!/^[a-f\d]{40}$/i.test(checksum))
          throw new Error(loaderName + ' 依赖库校验信息无效：' + basename(job.path))
        job.download.sha1 = checksum.toLowerCase()
      }
      await obtain(job, active)
    },
    signal
  )
  await storeProfile(root, id, bytes, signal)
  progress({ stage: '安装完成', completed: 1, total: 1 })
  return id
}
