import { containsCredential, privatePackPath } from './privacy'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileUnder, localVersion, type Version } from '../game/metadata'
import { modrinth, type ApiVersion } from '../resources/catalog'
import { writeZip, type ZipInput } from '../archives/zip-writer'
import type { PackExportItem, PackExportOptions } from '../../shared/catalog'
import type { Progress } from '../game/install'

const folders = new Set([
  'mods',
  'config',
  'defaultconfigs',
  'kubejs',
  'scripts',
  'resourcepacks',
  'shaderpacks',
  'saves',
  'datapacks',
  'schematics',
  'journeymap',
  'xaero',
  'patchouli_books',
  'options.txt',
  'servers.dat',
  'optionsof.txt',
  'optionsshaders.txt'
])
export async function packFiles(workDir: string): Promise<PackExportItem[]> {
  const files: PackExportItem[] = []
  async function visit(base: string): Promise<void> {
    let list
    try {
      list = await readdir(base ? fileUnder(workDir, base) : workDir, { withFileTypes: true })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return
      throw e
    }
    for (const item of list) {
      if (item.isSymbolicLink() || (!base && !folders.has(item.name.toLowerCase()))) continue
      const path = base ? base + '/' + item.name : item.name
      if (
        privatePackPath(path) ||
        /^mods\/(?:preview_)?OptiFine_[^/]*\.jar(?:\.disabled)?$/i.test(path)
      )
        continue
      if (item.isDirectory()) await visit(path)
      else if (item.isFile()) {
        if (await containsCredential(fileUnder(workDir, path), path)) continue
        files.push({ path, size: (await lstat(fileUnder(workDir, path))).size })
        if (files.length > 65000) throw new Error('实例文件超过 ZIP 数量上限')
      }
    }
  }
  await visit('')
  return files.sort((a, b) => a.path.localeCompare(b.path, 'zh'))
}
export async function dependenciesFor(root: string, id: string): Promise<Record<string, string>> {
  const version = (await localVersion(root, id)) as Version & {
    clientVersion?: string
    fangjingPackDependencies?: Record<string, string>
  }
  const hint = version.fangjingPackDependencies ?? {}
  const game = version.clientVersion || hint.minecraft || version.jar || version.inheritsFrom || id
  const result: Record<string, string> = { minecraft: game }
  for (const lib of version.libraries ?? []) {
    const [group, name, build] = lib.name.split(':')
    if (!build) continue
    if (group === 'net.fabricmc' && name === 'fabric-loader') result['fabric-loader'] ??= build
    else if (group === 'org.quiltmc' && name === 'quilt-loader') result['quilt-loader'] ??= build
    else if (group === 'net.neoforged' && ['neoforge', 'forge'].includes(name))
      result.neoforge ??= build.replace(game + '-', '')
    else if (group === 'net.minecraftforge' && ['forge', 'fmlloader'].includes(name))
      result.forge ??= build.replace(game + '-', '')
  }
  if (Object.keys(result).length === 1) {
    for (const key of ['forge', 'neoforge', 'quilt-loader', 'fabric-loader'])
      if (typeof hint[key] === 'string') result[key] = hint[key]
  }
  return result
}
export async function fileHashes(
  path: string,
  signal?: AbortSignal
): Promise<{ sha1: string; sha512: string }> {
  const a = createHash('sha1'),
    b = createHash('sha512')
  for await (const part of createReadStream(path, { signal })) {
    a.update(part)
    b.update(part)
  }
  return { sha1: a.digest('hex'), sha512: b.digest('hex') }
}
export async function exportPack(
  root: string,
  id: string,
  workDir: string,
  destination: string,
  options: PackExportOptions,
  progress: Progress,
  signal?: AbortSignal
): Promise<void> {
  if (
    !options.name?.trim() ||
    !options.version?.trim() ||
    typeof options.summary !== 'string' ||
    !Array.isArray(options.files)
  )
    throw new Error('请填写整合包名称和版本')
  const allowed = new Map((await packFiles(workDir)).map((f) => [f.path, f]))
  const entries: ZipInput[] = []
  const indexed: {
    path: string
    fileSize: number
    downloads: string[]
    hashes: { sha1: string; sha512: string }
  }[] = []
  const files = [...new Set(options.files)]
  const canonical = await realpath(workDir)
  for (const [i, path] of files.entries()) {
    if (!allowed.has(path)) throw new Error('文件不在可导出范围内：' + path)
    const full = fileUnder(canonical, path)
    if ((await realpath(full)) !== resolve(full)) throw new Error('实例文件路径发生变化：' + path)
    signal?.throwIfAborted()
    if (
      !options.bundle &&
      /^(mods|resourcepacks|shaderpacks)\//.test(path) &&
      /\.(jar|zip)$/i.test(path)
    ) {
      const hashes = await fileHashes(full, signal)
      let ver: ApiVersion
      try {
        ver = await modrinth<ApiVersion>(
          'version_file/' + hashes.sha512,
          new URLSearchParams({ algorithm: 'sha512' })
        )
      } catch (e) {
        if ((e as { status?: number }).status === 404)
          throw new Error('Modrinth 未收录 ' + path + '，可选择打包本地资源后重试', { cause: e })
        throw e
      }
      const file = ver.files.find((f) => f.hashes.sha512 === hashes.sha512)
      if (!file || !file.url.startsWith('https://cdn.modrinth.com/'))
        throw new Error('未找到匹配的资源文件：' + path)
      indexed.push({ path, fileSize: file.size, downloads: [file.url], hashes })
    } else entries.push({ name: 'overrides/' + path, path: full })
    progress({ stage: '整理导出文件', completed: i + 1, total: files.length })
  }
  const dependencies = await dependenciesFor(root, id)
  const manifest = {
    formatVersion: 1,
    game: 'minecraft',
    name: options.name.trim(),
    versionId: options.version.trim(),
    summary: options.summary,
    dependencies,
    files: indexed
  }
  entries.unshift({
    name: 'modrinth.index.json',
    data: Buffer.from(JSON.stringify(manifest, null, 2))
  })
  await writeZip(destination, entries, signal, (completed, total) =>
    progress({ stage: '写入整合包', completed, total })
  )
}
