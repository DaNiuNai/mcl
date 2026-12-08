import { basename, dirname, join } from 'node:path'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { safeId, fileUnder } from '../game/metadata'
import type { Progress } from '../game/install'
import type { ZipArchive, ZipEntry } from '../archives/zip-reader'
import { privatePackPath } from './privacy'
import type { LaunchOverrides } from '../../shared/instances'
import {
  cfFile,
  cfClass,
  cfPackMetadata,
  type CursePackMetadata,
  ManualCurseFile,
  type RemoteFile
} from '../resources/curseforge'

export interface PackFile {
  path: string
  fileSize: number
  hashes: { sha1: string; sha512?: string }
  downloads: string[]
  env?: { client: 'required' | 'optional' | 'unsupported' }
}
export interface PackIndex {
  name: string
  versionId: string
  formatVersion: number
  game: string
  files: PackFile[]
  dependencies: Record<string, string>
}
export interface PackOptions {
  javaPath?: string
  chooseOptional?: (name: string) => Promise<boolean>
  skipUnknown?: (name: string) => Promise<boolean>
  allowSource?: (url: string) => Promise<boolean>
  chooseManual?: (file: ManualCurseFile) => Promise<string | undefined>
  chooseRoot?: (roots: string[]) => Promise<string>
  reviewLaunch?: (values: LaunchOverrides) => Promise<boolean>
  activateDirectory?: (root: string) => Promise<void>
}
interface LegacyManifest {
  name?: string
  version?: string
  versionId?: string
  gameVersion?: string
  minecraft?: { version: string; modLoaders?: { id: string; primary?: boolean }[] }
  overrides?: string
  launchInfo?: { javaArgument?: string[]; launchArgument?: string[] }
  fileApi?: string
  files?: {
    projectID: number
    fileID: number
    required: boolean
    type?: string
    path?: string
    hash?: string
    fileName?: string
  }[]
  components?: { uid: string; version?: string; cachedVersion?: string }[]
  addons?: { id: string; version: string }[]
}
export interface PackFormat {
  index: PackIndex
  layers: string[]
  fileHost?: string
  checksums?: Map<string, string>
  localFiles?: Map<string, string>
  launch?: LaunchOverrides
}
const keys: Record<string, string> = {
  game: 'minecraft',
  'net.minecraft': 'minecraft',
  'net.minecraftforge': 'forge',
  'net.neoforged': 'neoforge',
  'neo-forge': 'neoforge',
  'net.fabricmc.fabric-loader': 'fabric-loader',
  'org.quiltmc.quilt-loader': 'quilt-loader',
  fabric: 'fabric-loader',
  quilt: 'quilt-loader'
}
export function archiveMarker(entries: ZipEntry[], names: string[]): ZipEntry | undefined {
  const sorted = entries
    .filter((e) => names.includes(e.name.split('/').at(-1) ?? '') && e.name.split('/').length <= 2)
    .sort(
      (a, b) =>
        a.name.split('/').length - b.name.split('/').length ||
        names.indexOf(basename(a.name)) - names.indexOf(basename(b.name))
    )
  return sorted[0]
}
export async function readPack(
  archive: ZipArchive,
  marker: ZipEntry,
  options: PackOptions,
  signal?: AbortSignal
): Promise<PackFormat> {
  const base = marker.name.slice(0, marker.name.lastIndexOf('/') + 1)
  const name = basename(marker.name)
  const raw = await archive.readText(marker, 16 * 1024 * 1024, signal)
  if (name === 'modrinth.index.json')
    return {
      index: JSON.parse(raw.replace(/^\uFEFF/, '')),
      layers: ['overrides/', 'client-overrides/'].map((p) => base + p)
    }
  const m = JSON.parse(raw.replace(/^\uFEFF/, '')) as LegacyManifest
  const index: PackIndex = {
    formatVersion: 1,
    game: 'minecraft',
    name: m.name || base.replace(/\/$/, '') || '导入的整合包',
    versionId: m.version || m.versionId || '1.0',
    dependencies: Object.create(null),
    files: []
  }
  let layer = 'overrides'
  const launch: LaunchOverrides = {}
  const localFiles = new Map<string, string>()
  let fileHost: string | undefined
  let curseMetadata: CursePackMetadata | undefined
  const checksums = new Map<string, string>()
  async function addCurse(projectID: number, fileID: number): Promise<void> {
    let remote: RemoteFile, local: string | undefined
    try {
      remote = await cfFile(projectID, fileID, curseMetadata)
    } catch (e) {
      if (!(e instanceof ManualCurseFile) || !options.chooseManual) throw e
      local = await options.chooseManual(e)
      if (!local) throw e
      remote = e.file
    }
    const classId = curseMetadata?.projects.get(projectID)?.classId ?? (await cfClass(projectID))
    // Many packs use a global data-pack loader which reads CurseForge data packs from resourcepacks/.
    const folder =
      classId === 12 || classId === 6945
        ? 'resourcepacks'
        : classId === 6552
          ? 'shaderpacks'
          : 'mods'
    const path = folder + '/' + safeId(remote.name)
    if (local) localFiles.set(path, local)
    index.files.push({
      path,
      fileSize: remote.size,
      hashes: { sha1: remote.hashes.sha1! },
      downloads: [remote.url]
    })
  }
  if ((m.files?.length ?? 0) > 20000) throw new Error('整合包文件数超过限制')
  if (name !== 'modpack.json' && m.addons) {
    if (m.launchInfo?.javaArgument) launch.jvmArgs = m.launchInfo.javaArgument.join(' ')
    if (m.launchInfo?.launchArgument) launch.gameArgs = m.launchInfo.launchArgument.join(' ')
    for (const addon of m.addons) index.dependencies[keys[addon.id] ?? addon.id] = addon.version
    const included = new Set(archive.entries.map((e) => e.name))
    for (const f of m.files ?? []) {
      signal?.throwIfAborted()
      if (f.type === 'curse') {
        if (f.fileName && included.has(base + 'overrides/mods/' + safeId(f.fileName))) continue
        await addCurse(f.projectID, f.fileID)
      } else if (f.type === 'addon' && f.path) {
        const path = f.path.replaceAll('\\', '/')
        path.split('/').forEach(safeId)
        if (!/^[a-f\d]{40}$/i.test(f.hash ?? '')) throw new Error('MCBBS 文件缺少 SHA-1：' + path)
        if (included.has(base + 'overrides/' + path)) {
          checksums.set(path, f.hash!.toLowerCase())
          continue
        }
        if (!m.fileApi) throw new Error('整合包缺少文件及其补全来源：' + path)
        const api = new URL(m.fileApi)
        if (api.protocol !== 'https:' || api.port || api.username || api.password)
          throw new Error('整合包的补全来源必须为 HTTPS 地址')
        if (!fileHost) {
          if (!(await options.allowSource?.(api.origin)))
            throw new Error('未允许从整合包声明的地址补全文件：' + api.origin)
          fileHost = api.hostname
        }
        const url = new URL(api.href)
        url.search = ''
        url.hash = ''
        url.pathname =
          api.pathname.replace(/\/$/, '') +
          '/overrides/' +
          path.split('/').map(encodeURIComponent).join('/')
        index.files.push({
          path,
          fileSize: -1,
          downloads: [url.href],
          hashes: { sha1: f.hash!.toLowerCase() }
        })
      } else if (f.type) throw new Error('无法识别 MCBBS 文件类型：' + f.type)
    }
  } else if (name === 'mmc-pack.json') {
    layer = archive.entries.some((e) => e.name.startsWith(base + 'minecraft/'))
      ? 'minecraft'
      : '.minecraft'
    for (const c of m.components ?? [])
      if (!c.uid.startsWith('org.lwjgl'))
        index.dependencies[keys[c.uid] ?? c.uid] = c.version ?? c.cachedVersion ?? ''
    const cfg = archive.entries.find((e) => e.name === base + 'instance.cfg')
    if (cfg) {
      const text = await archive.readText(cfg, 128 * 1024, signal)
      const ini = new Map(
        text.split(/\r?\n/).flatMap((line) => {
          const i = line.indexOf('=')
          return i < 0 ? [] : [[line.slice(0, i).trim(), line.slice(i + 1).trim()]]
        })
      )
      index.name = ini.get('name') || index.name
      if (ini.get('OverrideMemory') === 'true') {
        const mb = Number(ini.get('MaxMemAlloc'))
        if (Number.isInteger(mb) && mb >= 512 && mb <= 16384) {
          launch.memoryMode = 'fixed'
          launch.memoryMb = mb
        }
      }
      if (ini.get('JoinServerOnLaunch') === 'true')
        launch.server = ini.get('JoinServerOnLaunchAddress')
      if (ini.get('JvmArgs')) launch.jvmArgs = ini.get('JvmArgs')
      if (ini.get('OverrideCommands') === 'true' && ini.get('PreLaunchCommand'))
        launch.beforeCommand = ini.get('PreLaunchCommand')
    }
  } else if (name === 'manifest.json' && m.minecraft) {
    index.dependencies.minecraft = m.minecraft.version
    const loaders = m.minecraft.modLoaders ?? []
    const primary = loaders.find((l) => l.primary) ?? loaders[0]
    if (primary) {
      const loader = primary
      const match = /^(fabric|quilt|forge|neoforge)-(.+)$/i.exec(loader.id)
      if (match) index.dependencies[keys[match[1]] ?? match[1]] = match[2]
      else if (!(await options.skipUnknown?.(loader.id)))
        throw new Error('无法识别加载器：' + loader.id)
    }
    layer = m.overrides || 'overrides'
    if (m.files && m.files.length > 8) curseMetadata = await cfPackMetadata(m.files, signal)
    if ((m.files?.length ?? 0) > 20000) throw new Error('整合包文件数超过限制')
    for (const file of m.files ?? []) {
      signal?.throwIfAborted()
      if (
        file.required === false &&
        options.chooseOptional &&
        !(await options.chooseOptional('CurseForge #' + file.projectID))
      )
        continue
      await addCurse(file.projectID, file.fileID)
    }
  } else if (name === 'modpack.json' && m.gameVersion) {
    index.dependencies.minecraft = m.gameVersion
    layer = archive.entries.some((e) => e.name.startsWith(base + 'minecraft/'))
      ? 'minecraft'
      : '.minecraft'
    const desc = archive.entries.find((e) => e.name === base + layer + '/pack.json')
    if (desc) {
      const profile = JSON.parse(await archive.readText(desc, 8 * 1024 * 1024, signal)) as {
        patches?: { id: string; version?: string }[]
        libraries?: { name: string }[]
      }
      for (const patch of profile.patches ?? []) {
        const key = keys[patch.id] ?? patch.id
        if (
          patch.version &&
          ['forge', 'neoforge', 'fabric-loader', 'quilt-loader', 'optifine'].includes(key)
        )
          index.dependencies[key] = patch.version
      }
      for (const lib of profile.libraries ?? []) {
        const [group, artifact, build] = lib.name.split(':')
        if (!build) continue
        const key =
          group === 'net.minecraftforge' && artifact === 'forge'
            ? 'forge'
            : group === 'net.neoforged' && ['neoforge', 'forge'].includes(artifact)
              ? 'neoforge'
              : group === 'net.fabricmc' && artifact === 'fabric-loader'
                ? 'fabric-loader'
                : group === 'org.quiltmc' && artifact === 'quilt-loader'
                  ? 'quilt-loader'
                  : group === 'optifine' && artifact.toLowerCase() === 'optifine'
                    ? 'optifine'
                    : undefined
        if (key)
          index.dependencies[key] ??= build
            .replace(m.gameVersion + '-', '')
            .replace(m.gameVersion + '_', '')
      }
    }
  } else throw new Error('无法识别整合包清单')
  return {
    index,
    launch,
    localFiles,
    fileHost,
    checksums,
    layers: [base + layer.replace(/\/$/, '') + '/']
  }
}
export async function plainClient(
  archive: ZipArchive,
  archivePath: string,
  root: string,
  options: PackOptions,
  progress: Progress,
  signal?: AbortSignal
): Promise<string> {
  const find = /^((?:[^/]+\/)*)versions\/([^/]+)\/\2\.json$/i
  const matches = archive.entries.map((e) => e.name.match(find)).filter((m) => m !== null)
  if (!matches.length) throw new Error('未找到支持的整合包清单或 Minecraft 客户端目录')
  if (!options.activateDirectory) throw new Error('导入普通客户端需要支持添加游戏目录的启动器窗口')
  const roots = [...new Set(matches.map((m) => m[1]))].sort((a, b) => a.length - b.length)
  const base = roots.length > 1 && options.chooseRoot ? await options.chooseRoot(roots) : roots[0]
  if (!roots.includes(base)) throw new Error('没有选择有效的 Minecraft 目录')
  const nestedRoots = roots.filter((r) => r.length > base.length && r.startsWith(base))
  const entries = archive.entries.filter(
    (e) =>
      e.name.startsWith(base) &&
      !e.name.endsWith('/') &&
      !nestedRoots.some((r) => e.name.startsWith(r)) &&
      !privatePackPath(e.name.slice(base.length))
  )
  const version = matches.find((m) => m[1] === base)![2]
  const size = entries.reduce((n, e) => n + e.size, 0)
  if (size > 32 * 1024 ** 3) throw new Error('客户端解包超过 32 GB')
  const targetParent = join(root, 'imported-clients')
  await mkdir(targetParent, { recursive: true })
  const name = basename(archivePath)
    .replace(/\.[^.]*$/, '')
    .replace(/[^\p{L}\p{N}_-]/gu, '-')
    .slice(0, 35)
  const target = await mkdtemp(join(targetParent, name + '-'))
  let kept = false
  try {
    let completed = 0
    for (const entry of entries) {
      const path = fileUnder(target, entry.name.slice(base.length))
      await mkdir(dirname(path), { recursive: true })
      await archive.write(entry, path, 0o644, signal)
      progress({ stage: '导入客户端文件', completed: ++completed, total: entries.length })
    }
    signal?.throwIfAborted()
    await options.activateDirectory(target)
    kept = true
    return safeId(version)
  } finally {
    if (!kept) await rm(target, { recursive: true, force: true })
  }
}
