import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { installFabric, installVersion } from './game-install'
import type { Progress } from './game-install'
import { installQuilt } from './loaders'
import { fileUnder, safeId } from './game-metadata'
import { ZipArchive } from './pack-archive'
import type { ZipEntry } from './pack-archive'
import { writeResource } from './resource-file'

interface PackFile {
  path: string
  fileSize: number
  hashes: { sha1: string; sha512: string }
  downloads: string[]
  env?: { client: 'required' | 'optional' | 'unsupported' }
}
interface PackIndex {
  name: string
  versionId: string
  formatVersion: number
  game: string
  files: PackFile[]
  dependencies: Record<string, string>
}
const mib = 1024 * 1024
const downloadHosts = new Set([
  'cdn.modrinth.com',
  'github.com',
  'raw.githubusercontent.com',
  'gitlab.com'
])
const redirectHosts = new Set([
  ...downloadHosts,
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'objects-origin.githubusercontent.com',
  'storage.googleapis.com'
])
const windowsReserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

function relativePath(name: string): string {
  if (typeof name !== 'string' || !name || name.length > 1500) throw new Error('整合包文件路径无效')
  for (const part of name.split('/')) {
    safeId(part)
    if (windowsReserved.test(part)) throw new Error('整合包包含保留文件名：' + name)
  }
  return name
}

function checkIndex(raw: string): PackIndex {
  const data: PackIndex = JSON.parse(raw.replace(/^\uFEFF/, ''))
  if (data?.formatVersion !== 1 || data.game !== 'minecraft')
    throw new Error('仅支持 Minecraft 的 Modrinth v1 整合包')
  if (
    !data.dependencies ||
    !Array.isArray(data.files) ||
    typeof data.name !== 'string' ||
    typeof data.versionId !== 'string' ||
    !data.name.trim() ||
    !data.versionId.trim()
  )
    throw new Error('整合包缺少名称、版本号或文件清单')
  const unsupported = Object.keys(data.dependencies).filter(
    (key) => !['minecraft', 'fabric-loader', 'quilt-loader'].includes(key)
  )
  if (unsupported.length) throw new Error('此整合包需要暂未支持的依赖：' + unsupported.join('、'))
  safeId(data.dependencies.minecraft)
  const loaders = ['fabric-loader', 'quilt-loader'].filter((key) =>
    Object.hasOwn(data.dependencies, key)
  )
  if (loaders.length > 1) throw new Error('整合包同时指定了 Fabric 与 Quilt，无法选择加载器')
  for (const key of loaders) safeId(data.dependencies[key])
  if (data.files.length > 20000) throw new Error('整合包文件数超过限制')
  return data
}

function instanceName(index: PackIndex): string {
  const clean = (value: string): string => value.replace(/[<>:"/\\|?*\p{Cc}]/gu, '-').trim()
  const label = Array.from(clean(index.name) + ' ' + clean(index.versionId))
    .slice(0, 55)
    .join('')
    .replace(/[ .]+$/g, '')
  return !label || windowsReserved.test(label) ? 'Modrinth 整合包' : label
}

function trustedUrl(raw: string, allow: Set<string>): URL {
  const url = new URL(raw)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !allow.has(url.hostname)
  )
    throw new Error('不支持的整合包资源地址：' + url.hostname)
  return url
}
async function requestFile(raw: string, signal: AbortSignal): Promise<Response> {
  let url = trustedUrl(raw, downloadHosts)
  for (let count = 0; count < 6; count++) {
    const res = await fetch(url, {
      signal,
      redirect: 'manual',
      headers: { 'User-Agent': 'MCL-Electron/1.0 (Modrinth modpack installer)' }
    })
    if (![301, 302, 303, 307, 308].includes(res.status)) return res
    const location = res.headers.get('location')
    await res.body?.cancel()
    if (!location) throw new Error('整合包资源的重定向地址为空')
    url = trustedUrl(new URL(location, url).href, redirectHosts)
  }
  throw new Error('整合包资源重定向过多')
}

async function download(file: PackFile, path: string, signal: AbortSignal): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  let last: unknown
  for (const raw of file.downloads) {
    signal.throwIfAborted()
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(180000)])
    const part = path + '.' + randomUUID() + '.part'
    try {
      await writeResource(
        await requestFile(raw, timeout),
        part,
        file.fileSize,
        file.hashes,
        timeout
      )
      signal.throwIfAborted()
      await rename(part, path)
      return
    } catch (error) {
      last = error
    } finally {
      await rm(part, { force: true })
    }
  }
  throw new Error(`无法下载 ${file.path}：${last instanceof Error ? last.message : String(last)}`)
}

type Content = { path: string; file: PackFile } | { path: string; entry: ZipEntry }
function contents(index: PackIndex, entries: ZipEntry[]): Content[] {
  const result = new Map<string, Content>()
  const normalized = (path: string): string => relativePath(path).normalize('NFC').toLowerCase()
  const add = (layer: Set<string>, item: Content): void => {
    const key = normalized(item.path)
    if (layer.has(key)) throw new Error('整合包包含重复的文件：' + item.path)
    layer.add(key)
    result.set(key, item)
  }
  const files = new Set<string>()
  for (const file of index.files) {
    if (!file || typeof file.path !== 'string') throw new Error('整合包文件路径无效')
    relativePath(file.path)
    if (file.env?.client === 'unsupported') continue
    if (file.env && !['required', 'optional'].includes(file.env.client))
      throw new Error('无法识别资源的客户端环境：' + file.path)
    if (
      !Number.isSafeInteger(file.fileSize) ||
      file.fileSize < 0 ||
      file.fileSize > 2 ** 31 ||
      !/^[a-f\d]{40}$/i.test(file.hashes?.sha1 ?? '') ||
      !/^[a-f\d]{128}$/i.test(file.hashes?.sha512 ?? '') ||
      !Array.isArray(file.downloads) ||
      !file.downloads.length ||
      file.downloads.length > 32
    )
      throw new Error('整合包资源信息或校验值不完整：' + file.path)
    add(files, { path: file.path, file })
  }
  for (const prefix of ['overrides/', 'client-overrides/']) {
    const layer = new Set<string>()
    for (const entry of entries) {
      if (!entry.name.startsWith(prefix) || entry.name.endsWith('/')) continue
      add(layer, { path: entry.name.slice(prefix.length), entry })
    }
  }
  let total = 0
  for (const [key, item] of result) {
    total += 'file' in item ? item.file.fileSize : item.entry.size
    if (total > 16 * 1024 * mib) throw new Error('整合包解包后超过 16 GB')
    const parts = key.split('/')
    for (let end = 1; end < parts.length; end++) {
      if (result.has(parts.slice(0, end).join('/')))
        throw new Error('整合包文件与目录同名：' + item.path)
    }
  }
  return [...result.values()]
}

async function reserveInstance(root: string, label: string): Promise<string> {
  const versions = join(root, 'versions')
  await mkdir(versions, { recursive: true })
  for (let i = 1; i <= 10000; i++) {
    const id = i === 1 ? label : `${label} (${i})`
    try {
      await mkdir(join(versions, id))
      return id
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error('同名实例过多，请更换游戏目录')
}

export async function installModpack(
  gameDir: string,
  archivePath: string,
  onProgress: Progress,
  signal?: AbortSignal
): Promise<string> {
  signal?.throwIfAborted()
  onProgress({ stage: '读取 Modrinth 整合包', completed: 0, total: 1 })
  const archive = await ZipArchive.open(archivePath, 2 ** 31)
  let instanceDir = ''
  let committed = false
  try {
    const descriptors = archive.entries.filter((entry) => entry.name === 'modrinth.index.json')
    if (descriptors.length !== 1) throw new Error('整合包根目录需要唯一的 modrinth.index.json')
    const index = checkIndex(await archive.readText(descriptors[0], 16 * mib, signal))
    const items = contents(index, archive.entries)
    const base = index.dependencies.minecraft
    const fabric = index.dependencies['fabric-loader']
    const quilt = index.dependencies['quilt-loader']
    const progress: Progress = (p) => {
      if (p.stage !== '安装完成') onProgress(p)
    }
    let inherited = base
    if (fabric) inherited = await installFabric(gameDir, base, progress, signal, fabric)
    else if (quilt) inherited = await installQuilt(gameDir, base, progress, signal, quilt)
    else await installVersion(gameDir, base, progress, signal)
    signal?.throwIfAborted()
    const id = await reserveInstance(gameDir, instanceName(index))
    instanceDir = join(gameDir, 'versions', id)
    const profileName = (id + '.json').normalize('NFC').toLowerCase()
    if (items.some((i) => i.path.split('/')[0].normalize('NFC').toLowerCase() === profileName))
      throw new Error('整合包内容与实例配置文件重名')
    const abort = new AbortController()
    const active = signal ? AbortSignal.any([abort.signal, signal]) : abort.signal
    let next = 0,
      completed = 0
    const stage = '安装整合包文件'
    onProgress({ stage, completed, total: items.length })
    async function worker(): Promise<void> {
      try {
        while (next < items.length) {
          active.throwIfAborted()
          const item = items[next++]
          const target = fileUnder(instanceDir, item.path)
          if ('file' in item) await download(item.file, target, active)
          else {
            await mkdir(dirname(target), { recursive: true })
            await archive.write(item.entry, target, 0o644, active)
          }
          onProgress({ stage, completed: ++completed, total: items.length })
        }
      } catch (error) {
        abort.abort(error)
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, items.length) }, worker))
    active.throwIfAborted()
    const tmp = join(instanceDir, '.profile-' + randomUUID())
    await writeFile(
      tmp,
      JSON.stringify(
        { id, inheritsFrom: inherited, type: 'custom', fangjingIsolated: true },
        null,
        2
      ),
      { flag: 'wx', signal }
    )
    signal?.throwIfAborted()
    await rename(tmp, join(instanceDir, id + '.json'))
    committed = true
    onProgress({ stage: '安装完成', completed: 1, total: 1 })
    return id
  } finally {
    await archive.close()
    if (instanceDir && !committed) await rm(instanceDir, { recursive: true, force: true })
  }
}
