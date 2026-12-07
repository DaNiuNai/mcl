import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { dirname, isAbsolute, join, posix, relative, sep } from 'node:path'
import { fileUnder, localVersion } from './game-metadata'
import type { Download } from './game-metadata'
import { batch, checkHash, matches, obtain, request } from './game-install'
import type { Progress } from './game-install'

const runtimesUrl =
  'https://piston-meta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json'

export interface JavaRuntime {
  path: string
  version: string
  major: number
}

interface RuntimeBuild {
  manifest: Download
  version: { name: string; released: string }
}

type RuntimeFile =
  | { type: 'directory' }
  | { type: 'link'; target: string }
  | { type: 'file'; executable?: boolean; downloads: { raw: Download } }
type RuntimeCatalog = Record<string, Record<string, RuntimeBuild[]>>

function runtimeDir(root: string): string {
  return join(root, 'runtime', 'fangjing-' + process.platform + '-' + process.arch)
}

function javaBinary(home: string): string {
  if (process.platform === 'darwin')
    return join(home, 'jre.bundle', 'Contents', 'Home', 'bin', 'java')
  return join(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
}

function platforms(): string[] {
  switch (process.platform + '-' + process.arch) {
    case 'darwin-arm64':
      return ['mac-os-arm64', 'mac-os']
    case 'darwin-x64':
      return ['mac-os']
    case 'win32-arm64':
      return ['windows-arm64', 'windows-x64']
    case 'win32-x64':
      return ['windows-x64']
    case 'win32-ia32':
      return ['windows-x86']
    case 'linux-x64':
      return ['linux']
    case 'linux-ia32':
      return ['linux-i386']
    default:
      return []
  }
}

export function needsIntelJava(component?: string): boolean {
  // Java 17 beta was shipped with the Intel-only LWJGL builds used by 1.18.
  return (
    process.platform === 'darwin' && process.arch === 'arm64' && component === 'java-runtime-beta'
  )
}

function runtimeSlot(major: number, component?: string): string {
  return String(major) + (needsIntelJava(component) ? '-x64' : '')
}

export async function componentFor(
  root: string,
  id?: string,
  major?: number
): Promise<string | undefined> {
  if (!id) return undefined
  const version = await localVersion(root, id).catch(() => undefined)
  return version?.javaVersion?.majorVersion === major ? version?.javaVersion?.component : undefined
}

export async function managedJava(
  root: string,
  required?: number,
  component?: string
): Promise<JavaRuntime | null> {
  const parent = runtimeDir(root)
  const entries = required
    ? [runtimeSlot(required, component)]
    : (await readdir(parent).catch(() => []))
        .filter((n) => /^\d+(?:-x64)?$/.test(n))
        .sort((a, b) => parseInt(b, 10) - parseInt(a, 10) || a.length - b.length)
  for (const entry of entries) {
    try {
      const marker = JSON.parse(await readFile(join(parent, entry, 'current.json'), 'utf8')) as {
        directory: string
        version: string
      }
      if (
        !/^[a-f0-9]{40}-[a-f0-9-]{36}$/.test(marker.directory) ||
        Number.parseInt(marker.version, 10) !== Number.parseInt(entry, 10)
      )
        continue
      const path = javaBinary(join(parent, entry, marker.directory))
      await access(path, constants.X_OK)
      return { path, version: marker.version, major: Number.parseInt(entry, 10) }
    } catch {
      // A cancelled install or an externally removed runtime must not prevent system Java detection.
    }
  }
  return null
}

export async function installJava(
  root: string,
  major: number,
  progress: Progress,
  signal?: AbortSignal,
  versionId?: string
): Promise<JavaRuntime> {
  if (!Number.isSafeInteger(major) || major < 1 || major > 100) throw new Error('Java 主版本无效')
  progress({ stage: '查询 Java ' + major + ' 运行时', completed: 0, total: 1 })
  const component = await componentFor(root, versionId, major)
  const catalog = (await (await request(runtimesUrl, signal)).json()) as RuntimeCatalog
  let selected: RuntimeBuild | undefined
  let platform: string | undefined
  for (const candidate of needsIntelJava(component) ? ['mac-os'] : platforms()) {
    const builds = Object.entries(catalog[candidate] ?? {})
      .filter(([key]) =>
        component && component in (catalog[candidate] ?? {})
          ? key === component
          : key !== 'minecraft-java-exe' && !key.endsWith('-snapshot')
      )
      .flatMap(([, entries]) => entries)
      .filter((build) => Number.parseInt(build.version.name, 10) === major)
      .sort((a, b) => Date.parse(b.version.released) - Date.parse(a.version.released))
    if (builds.length) {
      selected = builds[0]
      platform = candidate
      break
    }
  }
  if (!selected)
    throw new Error('Mojang 未为当前平台提供 Java ' + major + '，请在设置中选择已安装的 Java')
  const bytes = Buffer.from(await (await request(selected.manifest.url, signal)).arrayBuffer())
  checkHash(bytes, selected.manifest.sha1)
  const { files } = JSON.parse(bytes.toString('utf8')) as { files: Record<string, RuntimeFile> }
  const group = join(runtimeDir(root), runtimeSlot(major, component))
  const entries = Object.entries(files)
  const current = await managedJava(root, major, component)
  if (current) {
    const name = relative(group, current.path).split(sep)[0]
    if (name.startsWith(selected.manifest.sha1 + '-')) {
      const existing = join(group, name)
      let intact = true
      await batch(
        entries,
        '校验已安装的 Java ' + major,
        progress,
        async ([name, file]) => {
          const path = fileUnder(existing, name)
          if (file.type === 'file') {
            if (!(await matches(path, file.downloads.raw))) intact = false
            if (
              file.executable &&
              !(await access(path, constants.X_OK).then(
                () => true,
                () => false
              ))
            )
              intact = false
          }
          if (file.type === 'link' && (await readlink(path).catch(() => null)) !== file.target)
            intact = false
        },
        signal
      )
      if (intact) {
        progress({ stage: 'Java 安装完成', completed: 1, total: 1 })
        return current
      }
    }
  }
  await mkdir(group, { recursive: true })
  const staging = await mkdtemp(join(group, '.install-'))
  const directory = selected.manifest.sha1 + '-' + randomUUID()
  const destination = join(group, directory)
  const markerTemp = join(group, '.current-' + randomUUID())
  let published = false
  let moved = false
  try {
    for (const [name, file] of entries) {
      const path = fileUnder(staging, name)
      if (file.type === 'directory') await mkdir(path, { recursive: true })
    }
    const binaries = entries.filter(
      (entry): entry is [string, Extract<RuntimeFile, { type: 'file' }>] => entry[1].type === 'file'
    )
    const translated =
      process.arch === 'arm64' && (platform === 'mac-os' || platform === 'windows-x64')
    const stage = '下载 Java ' + major + (translated ? '（x64 兼容版）' : '')
    await batch(
      binaries,
      stage,
      progress,
      async ([name, file], active) => {
        const download = file.downloads.raw
        if (!download.sha1 || !/^[a-f\d]{40}$/.test(download.sha1))
          throw new Error('Java 运行时文件缺少 SHA-1 校验值')
        const path = fileUnder(staging, name)
        await obtain({ path, download }, active)
        if (file.executable) await chmod(path, 0o755)
      },
      signal
    )
    for (const [name, file] of entries) {
      if (file.type !== 'link') continue
      const target = posix.normalize(posix.join(posix.dirname(name), file.target))
      if (isAbsolute(file.target) || file.target.includes('\\') || !files[target])
        throw new Error('Java 运行时包含无效链接')
      fileUnder(staging, target)
      const path = fileUnder(staging, name)
      await mkdir(dirname(path), { recursive: true })
      await symlink(file.target, path, files[target].type === 'directory' ? 'dir' : 'file')
    }
    await access(javaBinary(staging))
    signal?.throwIfAborted()
    await rename(staging, destination)
    moved = true
    await writeFile(markerTemp, JSON.stringify({ directory, version: selected.version.name }), {
      flag: 'wx',
      signal
    })
    signal?.throwIfAborted()
    await rename(markerTemp, join(group, 'current.json'))
    published = true
    progress({ stage: 'Java 安装完成', completed: 1, total: 1 })
    return { path: javaBinary(destination), version: selected.version.name, major }
  } finally {
    await rm(markerTemp, { force: true })
    if (!published) await rm(moved ? destination : staging, { recursive: true, force: true })
  }
}
