import { instanceInfo } from '../instances/config'
import type { InstanceMetadata } from '../../shared/instances'
import { readFile, readdir } from 'node:fs/promises'
import { release } from 'node:os'
import { join, resolve } from 'node:path'

export interface Download {
  url: string
  path?: string
  size?: number
  sha1?: string
}

interface Rule {
  action: 'allow' | 'disallow'
  os?: { name?: string; arch?: string; version?: string }
  features?: Record<string, boolean>
}

export type Argument = string | { value: string | string[]; rules?: Rule[] }

interface Library {
  name: string
  sha1?: string
  size?: number
  url?: string
  rules?: Rule[]
  downloads?: { artifact?: Download; classifiers?: Record<string, Download> }
  natives?: Record<string, string>
  extract?: { exclude?: string[] }
}

export interface Version {
  id: string
  type?: string
  releaseTime?: string
  javaVersion?: { majorVersion: number; component?: string }
  fangjingIsolated?: boolean
  inheritsFrom?: string
  jar?: string
  mainClass: string
  libraries?: Library[]
  downloads?: { client?: Download }
  assetIndex?: Download & { id: string }
  assets?: string
  logging?: { client?: { file: Download & { id: string }; argument: string } }
  arguments?: { jvm?: Argument[]; game?: Argument[] }
  minecraftArguments?: string
}

export interface CatalogVersion {
  id: string
  type: string
  releaseTime: string
}

export interface InstalledVersion extends CatalogVersion, InstanceMetadata {
  javaMajor: number
  isolated?: boolean
}

const platforms: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'windows',
  darwin: 'osx',
  linux: 'linux'
}
const platformName = platforms[process.platform]

export function safeId(value: string): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    /[\\/:*?"<>|\p{Cc}]/u.test(value) ||
    value.endsWith('.') ||
    value.endsWith(' ')
  ) {
    throw new Error('版本或文件名称无效')
  }
  return value
}

export function fileUnder(root: string, relative: string): string {
  const parts = relative.split('/')
  parts.forEach(safeId)
  return resolve(root, ...parts)
}

export function rulesAllow(rules?: Rule[], features: Record<string, boolean> = {}): boolean {
  if (!rules) return true
  const archNames: Record<string, string[]> = {
    x64: ['x86_64', 'amd64', 'x64'],
    ia32: ['x86', 'i386', 'i686'],
    arm64: ['aarch64', 'arm64']
  }
  let allow = false
  for (const rule of rules) {
    const os = rule.os
    if (os?.name && os.name !== platformName) continue
    if (os?.arch && !(archNames[process.arch] ?? [process.arch]).includes(os.arch)) continue
    if (os?.version && !new RegExp(os.version).test(release())) continue
    if (
      Object.entries(rule.features ?? {}).some(([key, value]) => Boolean(features[key]) !== value)
    )
      continue
    allow = rule.action === 'allow'
  }
  return allow
}

export interface LibraryFile {
  path: string
  download: Download
  native?: { exclude: string[] }
}

export function libraryFiles(root: string, libraries: Library[] = []): LibraryFile[] {
  const result: LibraryFile[] = []
  for (const lib of libraries) {
    if (!rulesAllow(lib.rules)) continue
    let artifact = lib.downloads?.artifact
    if (!lib.downloads) {
      const [coords, extension = 'jar'] = lib.name.split('@')
      const [group, name, version, classifier] = coords.split(':')
      if (!group || !name || !version) throw new Error('无法识别依赖库：' + lib.name)
      const path = [
        group.replaceAll('.', '/'),
        name,
        version,
        [name, version, classifier].filter(Boolean).join('-') + '.' + extension
      ].join('/')
      artifact = {
        path,
        sha1: lib.sha1,
        size: lib.size,
        url: (lib.url ?? 'https://libraries.minecraft.net/').replace(/\/?$/, '/') + path
      }
    }
    if (artifact?.path) result.push({ path: fileUnder(root, artifact.path), download: artifact })
    const classifier =
      platformName &&
      lib.natives?.[platformName]?.replace('${arch}', process.arch === 'ia32' ? '32' : '64')
    const native = classifier ? lib.downloads?.classifiers?.[classifier] : undefined
    if (native?.path) {
      result.push({
        path: fileUnder(root, native.path),
        download: native,
        native: { exclude: lib.extract?.exclude ?? [] }
      })
    }
  }
  return result
}

function mergeVersion(parent: Version, child: Version): Version {
  const args = (key: 'game' | 'jvm'): Argument[] => [
    ...(parent.arguments?.[key] ?? []),
    ...(child.arguments?.[key] ?? [])
  ]
  const libraryKey = (name: string): string => {
    const [group, artifact, , classifier] = name.split(':')
    return [group, artifact, classifier].join(':')
  }
  const override = new Set(child.libraries?.map((lib) => libraryKey(lib.name)))
  return {
    ...parent,
    ...child,
    fangjingIsolated: child.fangjingIsolated,
    jar: child.jar ?? parent.jar ?? parent.id,
    arguments:
      parent.arguments || child.arguments ? { jvm: args('jvm'), game: args('game') } : undefined,
    libraries: [
      ...(child.libraries ?? []),
      ...(parent.libraries ?? []).filter((lib) => !override.has(libraryKey(lib.name)))
    ]
  }
}

export async function localVersion(
  root: string,
  id: string,
  visited = new Set<string>()
): Promise<Version> {
  safeId(id)
  if (visited.has(id) || visited.size > 32) throw new Error('版本继承关系存在循环或层数过多')
  if (!visited.size) {
    const record = await readFile(
      join(root, 'versions', id, '.fangjing-components.json'),
      'utf8'
    ).catch((error) => {
      if (error.code === 'ENOENT') return undefined
      throw error
    })
    if (record) {
      const choice = JSON.parse(record) as { source: string; isolated: boolean }
      const source = safeId(choice.source)
      const version = await localVersion(root, source, new Set(['']))
      return { ...version, id, jar: version.jar ?? source, fangjingIsolated: choice.isolated }
    }
  }
  visited.add(id)
  const file = join(root, 'versions', id, id + '.json')
  const data: Version = JSON.parse(await readFile(file, 'utf8'))
  if (!data || typeof data !== 'object') throw new Error('版本描述文件无效')
  data.id = id
  return data.inheritsFrom
    ? mergeVersion(await localVersion(root, data.inheritsFrom, visited), data)
    : data
}

export async function scanVersions(root: string): Promise<InstalledVersion[]> {
  const folders = await readdir(join(root, 'versions'), { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const versions = await Promise.all(
    folders
      .filter((dir) => dir.isDirectory() && !dir.name.startsWith('.'))
      .map(async ({ name }) => {
        try {
          const version = await localVersion(root, name)
          if (!version.mainClass) throw new Error('版本描述文件缺少 mainClass')
          return {
            id: name,
            ...(await instanceInfo(root, name, version)),
            type: version.type ?? 'custom',
            releaseTime: version.releaseTime ?? '',
            javaMajor: version.javaVersion?.majorVersion ?? 8
          }
        } catch (failure) {
          const error = failure as NodeJS.ErrnoException
          return {
            id: name,
            type: 'error',
            javaMajor: 0,
            releaseTime: '',
            ...(await instanceInfo(root, name)),
            error: error.code === 'ENOENT' ? '版本描述文件或继承的版本缺失。' : error.message
          }
        }
      })
  )
  return versions.sort(
    (a, b) => b.releaseTime.localeCompare(a.releaseTime) || a.id.localeCompare(b.id)
  )
}
