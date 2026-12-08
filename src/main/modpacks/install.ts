import { cfWebsite } from '../resources/curseforge'
import { fileHashes } from './export'
import { updateEntry } from '../instances/config'
import { serverAddress } from '../game/multiplayer'
import { randomUUID } from 'node:crypto'
import { copyFile, stat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { installFabric, installVersion } from '../game/install'
import type { Progress } from '../game/install'
import { installForgeLoader, installOptiFineProfile, resolveOptiFine } from '../components/loaders'
import { dialog, shell, type BrowserWindow } from 'electron'
import {
  archiveMarker,
  plainClient,
  readPack,
  type PackOptions,
  type PackIndex,
  type PackFile
} from './formats'
import { installQuilt } from '../components/loaders'
import { fileUnder, safeId } from '../game/metadata'
import { ZipArchive } from '../archives/zip-reader'
import type { ZipEntry } from '../archives/zip-reader'
import { writeResource } from '../resources/download'

const mib = 1024 * 1024
const downloadHosts = new Set([
  'cdn.modrinth.com',
  'mediafilez.forgecdn.net',
  'edge.forgecdn.net',
  'media.forgecdn.net',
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

async function checkIndex(data: PackIndex, options: PackOptions): Promise<PackIndex> {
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
    (key) =>
      !['minecraft', 'fabric-loader', 'quilt-loader', 'forge', 'neoforge', 'optifine'].includes(key)
  )
  for (const key of unsupported) {
    if (!(await options.skipUnknown?.(key))) throw new Error('此整合包需要暂未支持的依赖：' + key)
    delete data.dependencies[key]
  }
  safeId(data.dependencies.minecraft)
  const loaders = ['fabric-loader', 'quilt-loader', 'forge', 'neoforge'].filter((key) =>
    Object.hasOwn(data.dependencies, key)
  )
  if (loaders.length > 1) throw new Error('整合包同时指定多个不兼容的加载器')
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
async function requestFile(raw: string, signal: AbortSignal, fileHost?: string): Promise<Response> {
  let url = trustedUrl(raw, fileHost ? new Set([...downloadHosts, fileHost]) : downloadHosts)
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
    url = trustedUrl(
      new URL(location, url).href,
      fileHost ? new Set([...redirectHosts, fileHost]) : redirectHosts
    )
  }
  throw new Error('整合包资源重定向过多')
}

async function download(
  file: PackFile,
  path: string,
  signal: AbortSignal,
  local?: string,
  fileHost?: string
): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  if (local) {
    if ((await stat(local)).size !== file.fileSize)
      throw new Error('本地文件大小不匹配：' + file.path)
    const part = path + '.' + randomUUID() + '.part'
    try {
      await copyFile(local, part)
      if ((await fileHashes(part, signal)).sha1 !== file.hashes.sha1.toLowerCase())
        throw new Error('本地文件 SHA-1 不匹配：' + file.path)
      signal.throwIfAborted()
      await rename(part, path)
    } finally {
      await rm(part, { force: true })
    }
    return
  }
  let last: unknown
  for (const raw of file.downloads) {
    signal.throwIfAborted()
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(180000)])
    const part = path + '.' + randomUUID() + '.part'
    try {
      await writeResource(
        await requestFile(raw, timeout, fileHost),
        part,
        file.fileSize < 0 ? undefined : file.fileSize,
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
function contents(
  index: PackIndex,
  entries: ZipEntry[],
  layers: string[],
  requireSha512: boolean
): Content[] {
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
      file.fileSize < (requireSha512 ? 0 : -1) ||
      file.fileSize > 2 ** 31 ||
      !/^[a-f\d]{40}$/i.test(file.hashes?.sha1 ?? '') ||
      (requireSha512 && !/^[a-f\d]{128}$/i.test(file.hashes?.sha512 ?? '')) ||
      !Array.isArray(file.downloads) ||
      !file.downloads.length ||
      file.downloads.length > 32
    )
      throw new Error('整合包资源信息或校验值不完整：' + file.path)
    add(files, { path: file.path, file })
  }
  for (const prefix of layers) {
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
  signal?: AbortSignal,
  options: PackOptions = {},
  depth = 0
): Promise<string> {
  signal?.throwIfAborted()
  if (depth > 2) throw new Error('嵌套整合包层数过多')
  onProgress({ stage: '读取整合包', completed: 0, total: 1 })
  const archive = await ZipArchive.open(archivePath, 0xffffffff)
  let instanceDir = ''
  let committed = false
  try {
    const marker = archiveMarker(archive.entries, [
      'mcbbs.packmeta',
      'mmc-pack.json',
      'modrinth.index.json',
      'manifest.json',
      'modpack.json'
    ])
    if (!marker) {
      const nested = archiveMarker(archive.entries, ['modpack.zip', 'modpack.mrpack'])
      if (!nested)
        return await plainClient(archive, archivePath, gameDir, options, onProgress, signal)
      if (nested.size === 0xffffffff) throw new Error('内嵌整合包需要 ZIP64，暂不支持')
      await mkdir(gameDir, { recursive: true })
      const temp = await mkdtemp(join(gameDir, '.import-'))
      try {
        const path = join(temp, 'modpack.zip')
        await archive.write(nested, path, 0o600, signal)
        return await installModpack(gameDir, path, onProgress, signal, options, depth + 1)
      } finally {
        await rm(temp, { recursive: true, force: true })
      }
    }
    const {
      index: parsed,
      layers,
      launch,
      localFiles,
      fileHost,
      checksums
    } = await readPack(archive, marker, options, signal)
    const index = await checkIndex(parsed, options)
    const selected: PackFile[] = []
    for (const f of index.files) {
      signal?.throwIfAborted()
      if (
        f.env?.client === 'optional' &&
        options.chooseOptional &&
        !(await options.chooseOptional(f.path))
      )
        continue
      selected.push(f)
    }
    index.files = selected
    const items = contents(
      index,
      archive.entries,
      layers,
      marker.name.endsWith('modrinth.index.json')
    )
    let importedLaunch = launch
    if (importedLaunch) {
      for (const value of Object.values(importedLaunch))
        if (typeof value === 'string' && (value.length > 8192 || value.includes('\0')))
          throw new Error('归档中的启动参数无效')
      if (importedLaunch.server) importedLaunch.server = serverAddress(importedLaunch.server)
      if (importedLaunch.beforeCommand) {
        importedLaunch.beforeCommand = importedLaunch.beforeCommand.replaceAll('\\"', '"')
        if (process.platform === 'win32')
          importedLaunch.beforeCommand = importedLaunch.beforeCommand.replace(
            /\$\{?(INST_(?:JAVA|MC_DIR|DIR|ID|NAME))\}?/g,
            '%$1%'
          )
      }
      if (
        (importedLaunch.jvmArgs || importedLaunch.gameArgs || importedLaunch.beforeCommand) &&
        !(await options.reviewLaunch?.(importedLaunch))
      ) {
        importedLaunch = { ...importedLaunch }
        delete importedLaunch.jvmArgs
        delete importedLaunch.gameArgs
        delete importedLaunch.beforeCommand
      }
    }
    const base = index.dependencies.minecraft
    const fabric = index.dependencies['fabric-loader']
    const quilt = index.dependencies['quilt-loader']
    const progress: Progress = (p) => {
      if (p.stage !== '安装完成') onProgress(p)
    }
    let inherited = base
    if (fabric) inherited = await installFabric(gameDir, base, progress, signal, fabric)
    else if (quilt) inherited = await installQuilt(gameDir, base, progress, signal, quilt)
    else if (index.dependencies.forge || index.dependencies.neoforge) {
      const family = index.dependencies.forge ? 'forge' : 'neoforge'
      inherited = await installForgeLoader(
        gameDir,
        base,
        family,
        index.dependencies[family],
        progress,
        signal,
        options.javaPath
      )
    } else if (index.dependencies.optifine)
      inherited = await installOptiFineProfile(
        gameDir,
        base,
        index.dependencies.optifine,
        progress,
        signal,
        options.javaPath
      )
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
          if ('file' in item)
            await download(item.file, target, active, localFiles?.get(item.path), fileHost)
          else {
            await mkdir(dirname(target), { recursive: true })
            await archive.write(item.entry, target, 0o644, active)
            const expected = checksums?.get(item.path)
            if (expected && (await fileHashes(target, active)).sha1 !== expected)
              throw new Error('整合包内文件校验失败：' + item.path)
          }
          onProgress({ stage, completed: ++completed, total: items.length })
        }
      } catch (error) {
        abort.abort(error)
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, items.length) }, worker))
    active.throwIfAborted()
    if (
      index.dependencies.optifine &&
      (fabric || quilt || index.dependencies.forge || index.dependencies.neoforge)
    )
      await resolveOptiFine(base, index.dependencies.optifine, join(instanceDir, 'mods'), signal)
    const tmp = join(instanceDir, '.profile-' + randomUUID())
    await writeFile(
      tmp,
      JSON.stringify(
        {
          id,
          inheritsFrom: inherited,
          type: 'custom',
          fangjingIsolated: true,
          fangjingPackDependencies: index.dependencies
        },
        null,
        2
      ),
      { flag: 'wx', signal }
    )
    signal?.throwIfAborted()
    await rename(tmp, join(instanceDir, id + '.json'))
    if (importedLaunch && Object.keys(importedLaunch).length)
      updateEntry(gameDir, id, { launch: importedLaunch })
    committed = true
    onProgress({ stage: '安装完成', completed: 1, total: 1 })
    return id
  } finally {
    await archive.close()
    if (instanceDir && !committed) await rm(instanceDir, { recursive: true, force: true })
  }
}

export function packOptions(
  window: BrowserWindow | null,
  javaPath?: string,
  activateDirectory?: (dir: string) => Promise<void>
): PackOptions {
  async function ask(message: string, detail: string, buttons: string[]): Promise<boolean> {
    if (!window) return false
    const { response } = await dialog.showMessageBox(window, {
      type: 'question',
      message,
      detail,
      buttons,
      cancelId: 1,
      defaultId: 0
    })
    return response === 0
  }
  return {
    javaPath,
    activateDirectory,
    chooseRoot: async (roots) => {
      if (!window) return roots[0]
      const { response } = await dialog.showMessageBox(window, {
        type: 'question',
        message: '选择要导入的 Minecraft 目录',
        buttons: [...roots.map((r) => r || '压缩包根目录'), '取消'],
        cancelId: roots.length
      })
      if (response >= roots.length) throw new Error('已取消目录选择')
      return roots[response]
    },
    allowSource: (url) => ask('从整合包声明的来源补全文件？', url, ['下载并校验', '取消安装']),
    chooseManual: async (file) => {
      if (!window) return undefined
      const r = await dialog.showMessageBox(window, {
        type: 'info',
        message: '此文件需要从作者页面手动取得',
        detail: file.file.name,
        buttons: ['选择已有文件', '打开官方文件页并选择', '取消'],
        cancelId: 2
      })
      if (r.response === 2) return undefined
      if (r.response === 1) {
        const url = new URL(await cfWebsite(String(file.projectId)))
        url.pathname = url.pathname.replace(/\/$/, '') + '/files/' + file.fileId
        await shell.openExternal(url.href)
      }
      const selected = await dialog.showOpenDialog(window, {
        title: '选择 ' + file.file.name,
        properties: ['openFile']
      })
      return selected.canceled ? undefined : selected.filePaths[0]
    },
    reviewLaunch: async (values) => {
      if (!window) return false
      const detail = [
        values.beforeCommand && '启动前命令：' + values.beforeCommand,
        values.jvmArgs && 'JVM 参数：' + values.jvmArgs,
        values.gameArgs && '游戏参数：' + values.gameArgs
      ]
        .filter(Boolean)
        .join('\n')
      const r = await dialog.showMessageBox(window, {
        type: 'question',
        message: '是否启用整合包自带的命令和启动参数？',
        detail,
        buttons: ['跳过这些命令和参数', '启用'],
        defaultId: 0,
        cancelId: 0
      })
      return r.response === 1
    },
    chooseOptional: (name) => ask('安装此可选文件？', name, ['安装', '跳过']),
    skipUnknown: (name) =>
      ask('跳过未识别的加载器？', name + ' 需要手动安装。', ['跳过并继续', '取消安装'])
  }
}
