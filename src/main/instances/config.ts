import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { lstat, readFile, readdir } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type {
  InstanceMetadata,
  IsolationPolicy,
  LaunchOverrides,
  RootEntry
} from '../../shared/instances'

interface RecordEntry extends InstanceMetadata {
  launch?: LaunchOverrides
  initialIsolation?: boolean
}
interface Config {
  roots: RootEntry[]
  global: LaunchOverrides
  isolationPolicy: IsolationPolicy
  instances: Record<string, RecordEntry>
}
const empty = (): Config => ({ roots: [], global: {}, isolationPolicy: 'global', instances: {} })
let config = empty()
let configDir: string | undefined
export function initializeInstances(dir: string): void {
  configDir = dir
  try {
    config = { ...empty(), ...JSON.parse(readFileSync(join(dir, 'instances.json'), 'utf8')) }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new Error('实例配置损坏，请检查 instances.json', { cause: error })
    config = empty()
  }
}
function key(root: string, id: string): string {
  return JSON.stringify([resolve(root), id])
}
export function instanceEntry(root: string, id: string): RecordEntry {
  return config.instances[key(root, id)] || {}
}
export function globalLaunch(): LaunchOverrides {
  return { ...config.global }
}
export function effectiveLaunch(root: string, id: string): LaunchOverrides {
  return { ...config.global, ...instanceEntry(root, id).launch }
}
export function isolationPolicy(): IsolationPolicy {
  return config.isolationPolicy
}
function write(next: Config): void {
  if (configDir) {
    mkdirSync(configDir, { recursive: true })
    const file = join(configDir, 'instances.json')
    writeFileSync(file + '.new', JSON.stringify(next), { mode: 0o600 })
    renameSync(file + '.new', file)
  }
  config = next
}
export function updateLaunch(
  root: string,
  id: string,
  values: LaunchOverrides,
  policy: IsolationPolicy
): void {
  if (id) updateEntry(root, id, { ...instanceEntry(root, id), launch: values })
  else write({ ...config, global: values, isolationPolicy: policy })
}
export function updateEntry(root: string, id: string, entry: RecordEntry): void {
  write({ ...config, instances: { ...config.instances, [key(root, id)]: entry } })
}
export function moveEntry(root: string, id: string, newId?: string): void {
  const items = { ...config.instances }
  if (newId && items[key(root, id)]) items[key(root, newId)] = items[key(root, id)]
  delete items[key(root, id)]
  write({ ...config, instances: items })
}
export function registeredRoots(currentRoot: string): RootEntry[] {
  const dirs = [...config.roots]
  if (!dirs.some((d) => d.path === currentRoot))
    dirs.push({ path: currentRoot, name: basename(currentRoot) || currentRoot })
  return dirs
}
export function rememberRoot(currentRoot: string, nextRoot: string): void {
  const roots = registeredRoots(currentRoot)
  if (!roots.some((d) => d.path === nextRoot))
    roots.push({ path: nextRoot, name: basename(nextRoot) || nextRoot })
  if (roots.length !== config.roots.length) setRoots(roots)
}
export function setRoots(roots: RootEntry[]): void {
  write({ ...config, roots })
}

async function legacyInfo(dir: string): Promise<Map<string, string>> {
  const file = join(dir, 'PCL', 'Setup.ini')
  const info = await lstat(file).catch(() => null)
  if (!info?.isFile() || info.size > 1024 * 1024) return new Map()
  const contents = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '')
  const entries = new Map<string, string>()
  for (const line of contents.split(/\r?\n/)) {
    const index = line.indexOf(':')
    if (index > 0) entries.set(line.slice(0, index).trim(), line.slice(index + 1).trim())
  }
  return entries
}
async function hasContents(dir: string, folders: boolean): Promise<boolean> {
  const files = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return files.some((f) => (folders ? f.isDirectory() : f.isFile()))
}
export async function instanceInfo(
  root: string,
  id: string,
  version?: {
    type?: string
    mainClass?: string
    fangjingIsolated?: boolean
    libraries?: { name: string }[]
  }
): Promise<InstanceMetadata & { isolated?: boolean }> {
  const dir = join(root, 'versions', id)
  const entry = instanceEntry(root, id)
  const old = await legacyInfo(dir)
  const modded =
    !!version &&
    (/(?:modlauncher|bootstraplauncher|quiltmc|fabricmc|launchwrapper|neoforged|minecraftforge)/i.test(
      version.mainClass || ''
    ) ||
      !!version.libraries?.some((l) =>
        /^(?:net\.minecraftforge|net\.neoforged|net\.fabricmc:fabric-loader|org\.quiltmc:quilt-loader)/.test(
          l.name
        )
      ))
  let isolated = entry.launch?.isolated ?? (version?.fangjingIsolated === true ? true : undefined)
  if (isolated === undefined) {
    const explicit = old.get('VersionArgumentIndieV2')
    if (explicit && /^(?:true|false|0|1)$/i.test(explicit)) isolated = /^(1|true)$/i.test(explicit)
    else if (['1', '2'].includes(old.get('VersionArgumentIndie') || ''))
      isolated = old.get('VersionArgumentIndie') === '1'
    else if (
      (await hasContents(join(dir, 'saves'), true)) ||
      (await hasContents(join(dir, 'mods'), false))
    )
      isolated = true
    else if (entry.initialIsolation !== undefined) isolated = entry.initialIsolation
    else if (config.isolationPolicy !== 'global' && version) {
      const preview = version.type !== 'release'
      isolated =
        config.isolationPolicy === 'all' ||
        (['modded', 'modded-preview'].includes(config.isolationPolicy) && modded) ||
        (['preview', 'modded-preview'].includes(config.isolationPolicy) && preview)
      if (configDir)
        updateEntry(root, id, { ...instanceEntry(root, id), initialIsolation: isolated })
    }
  }
  return {
    isolated,
    modded,
    favorite: entry.favorite ?? old.get('IsStar')?.toLowerCase() === 'true',
    description: entry.description ?? old.get('CustomInfo') ?? '',
    category:
      entry.category ||
      (
        { 1: 'hidden', 2: 'modded', 3: 'normal', 4: 'rare', 5: 'rare' } as Record<
          string,
          InstanceMetadata['category']
        >
      )[old.get('DisplayType') || ''] ||
      'auto',
    icon: entry.icon
  }
}
