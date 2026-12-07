import {
  cfCompatibility,
  cfFile,
  cfSearch,
  cfProject,
  cfVersions,
  cfTags,
  hasCurseKey
} from './curseforge'
import type { RemoteFile } from './curseforge'
import type {
  CatalogSearch,
  CatalogPage,
  ResourceProject,
  ResourceVersion,
  CatalogTag,
  ResourceKind
} from '../shared/catalog'
import { writeResource } from './resource-file'
import { safeId } from './game-metadata'
export interface ApiVersion {
  project_id: string
  dependencies: { project_id?: string; version_id?: string; dependency_type: string }[]
  id: string
  name: string
  version_number: string
  date_published: string
  game_versions: string[]
  loaders: string[]
  files: {
    filename: string
    size: number
    url: string
    primary: boolean
    hashes: { sha512: string }
  }[]
}
interface ApiProject {
  project_id: string
  title: string
  author: string
  description: string
  icon_url: string | null
  downloads: number
}

const kinds = new Set(['mod', 'modpack', 'datapack', 'resourcepack', 'shader'])
const sorts = new Set(['relevance', 'downloads', 'updated'])
const headers = { 'User-Agent': 'MCL-Electron/1.0 (Minecraft launcher; Modrinth catalog)' }
const pageSize = 12

export async function modrinth<T>(
  path: string,
  params?: URLSearchParams,
  body?: unknown
): Promise<T> {
  const url = new URL(path, 'https://api.modrinth.com/v2/')
  if (params) url.search = params.toString()
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...headers, 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(25_000)
  })
  if (!response.ok) {
    if (response.status === 429) throw new Error('Modrinth 的请求过于频繁，请稍后重试。')
    throw Object.assign(new Error(`Modrinth 请求失败（HTTP ${response.status}）`), {
      status: response.status
    })
  }
  return (await response.json()) as T
}

function checkedId(id: string): string {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,96}$/.test(id)) {
    throw new Error('资源编号无效。')
  }
  return id
}

function filterValue(value: string): string {
  if (typeof value !== 'string' || (value && !/^[\w. +()-]{1,90}$/.test(value))) {
    throw new Error('版本或加载器格式无效。')
  }
  return value.trim()
}

async function mrSearch(options: CatalogSearch): Promise<CatalogPage> {
  if (!kinds.has(options.kind) || !sorts.has(options.sort) || typeof options.query !== 'string') {
    throw new Error('资源搜索条件无效。')
  }
  if (!Number.isSafeInteger(options.page) || options.page < 1 || options.page > 100_000) {
    throw new Error('页码无效。')
  }
  const gameVersion = filterValue(options.gameVersion)
  const loader = filterValue(options.loader)
  const facets = [[`project_type:${options.kind}`]]
  if (gameVersion) facets.push([`versions:${gameVersion}`])
  if (loader) facets.push([`categories:${loader}`])
  if (options.tag && !options.tag.startsWith('cf:'))
    facets.push([`categories:${filterValue(options.tag)}`])
  const data = await modrinth<{ hits: ApiProject[]; total_hits: number }>(
    'search',
    new URLSearchParams({
      query: options.query.trim().slice(0, 200),
      index: options.sort,
      facets: JSON.stringify(facets),
      limit: String(pageSize),
      offset: String((options.page - 1) * pageSize)
    })
  )
  return {
    projects: data.hits.map((hit) => ({
      id: hit.project_id,
      title: hit.title,
      source: 'modrinth',
      author: hit.author,
      description: hit.description,
      icon: hit.icon_url?.startsWith('https://cdn.modrinth.com/') ? hit.icon_url : '',
      downloads: hit.downloads
    })),
    total: data.total_hits
  }
}

export async function getResourceVersions(
  projectId: string,
  gameVersion = '',
  loader = ''
): Promise<ResourceVersion[]> {
  if (projectId.startsWith('cf:')) return cfVersions(projectId.slice(3), gameVersion, loader)
  const params = new URLSearchParams({ include_changelog: 'false' })
  if (gameVersion) params.set('game_versions', JSON.stringify([filterValue(gameVersion)]))
  if (loader) params.set('loaders', JSON.stringify([filterValue(loader)]))
  const versions = await modrinth<ApiVersion[]>(`project/${checkedId(projectId)}/version`, params)
  return versions.map((v) => ({
    id: v.id,
    name: v.name,
    number: v.version_number,
    published: v.date_published,
    gameVersions: v.game_versions,
    loaders: v.loaders,
    dependencies: (v.dependencies ?? [])
      .filter(
        (d) =>
          (d.project_id || d.version_id) && ['required', 'optional'].includes(d.dependency_type)
      )
      .map((d) => ({
        id: d.project_id || 'mr-version:' + d.version_id,
        title: 'Modrinth ' + (d.project_id || d.version_id),
        required: d.dependency_type === 'required'
      })),
    files: [...v.files]
      .sort((a, b) => Number(b.primary) - Number(a.primary))
      .map((file) => ({ name: file.filename, size: file.size }))
  }))
}

const builtinNames: Record<string, string> = {
  钠: 'Sodium',
  铟: 'Indium',
  锂: 'Lithium',
  磷: 'Phosphor',
  虹彩: 'Iris',
  高清修复: 'OptiFine',
  连锁采集: 'VeinMiner',
  玉: 'Jade',
  机械动力: 'Create',
  应用能源: 'Applied Energistics',
  旅行地图: 'JourneyMap',
  Xaero的小地图: "Xaero's Minimap",
  暮色森林: 'The Twilight Forest',
  匠魂: 'Tinkers Construct',
  鼠标手势: 'Mouse Tweaks',
  物品管理器: 'Just Enough Items',
  苹果皮: 'AppleSkin',
  搬运: 'Carry On',
  农夫乐事: 'Farmers Delight',
  更好的第三人称: 'Better Third Person',
  精妙背包: 'Sophisticated Backpacks',
  更好的末地: 'BetterEnd',
  更好的下界: 'BetterNether',
  动态光源: 'Dynamic Lights',
  舒服细致: 'Soartex',
  流畅加载: 'Smooth Boot',
  投影: 'Litematica',
  方块放置: 'Tweakeroo',
  结构指南针: 'Explorers Compass',
  自然罗盘: 'Natures Compass',
  物品栏整理: 'Inventory Profiles Next',
  树叶快速腐烂: 'Fast Leaf Decay',
  实体渲染机制优化: 'Entity Culling',
  超多生物群系: "Biomes O' Plenty",
  群峦传说: 'TerraFirmaCraft',
  无中生有: 'Ex Nihilo'
}
let chineseNames = new Map(Object.entries(builtinNames))
export function aliasMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('映射文件应为“中文名: 英文项目名”的 JSON 对象')
  const entries = Object.entries(value)
  if (
    entries.length > 50000 ||
    entries.some(
      ([k, v]) =>
        typeof v !== 'string' || !k.trim() || !v.trim() || k.length > 200 || v.length > 200
    )
  )
    throw new Error('映射条目格式无效')
  return Object.fromEntries(entries.map(([k, v]) => [k.trim(), v.trim()]))
}
export function setAliases(map: Record<string, string>): void {
  chineseNames = new Map([...Object.entries(builtinNames), ...Object.entries(map)])
}
export async function searchResources(input: CatalogSearch): Promise<CatalogPage> {
  if (
    !kinds.has(input.kind) ||
    !sorts.has(input.sort) ||
    typeof input.query !== 'string' ||
    !Number.isInteger(input.page) ||
    input.page < 1 ||
    input.page > 100000
  )
    throw new Error('搜索条件无效')
  const options = {
    ...input,
    query: (chineseNames.get(input.query.trim()) ?? input.query).slice(0, 200),
    gameVersion: filterValue(input.gameVersion),
    loader: filterValue(input.loader)
  }
  const source = options.source ?? 'modrinth'
  const requests: Promise<CatalogPage>[] = []
  if (source !== 'curseforge' && !options.tag?.startsWith('cf:')) requests.push(mrSearch(options))
  if (
    source === 'curseforge' ||
    (source === 'all' && hasCurseKey() && (!options.tag || options.tag.startsWith('cf:')))
  )
    requests.push(cfSearch(options))
  const result = await Promise.allSettled(requests)
  const pages = result.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  const warnings = result.flatMap((r) => (r.status === 'rejected' ? [String(r.reason)] : []))
  if (!pages.length) throw new Error(warnings.join('；') || '资源来源不可用')
  if (source === 'all' && !hasCurseKey()) warnings.push('配置 CurseForge API Key 后可搜索该平台。')
  const projects = pages.flatMap((p) => p.projects)
  if (options.sort === 'downloads') projects.sort((a, b) => b.downloads - a.downloads)
  const translations = new Map(
    [...chineseNames.entries()].map(([zh, en]) => [en.toLocaleLowerCase(), zh])
  )
  for (const p of projects) {
    const zh = translations.get(p.title.toLocaleLowerCase())
    if (zh && zh !== p.title) p.title = zh + ' · ' + p.title
  }
  return {
    projects,
    total: pages.reduce((sum, p) => sum + p.total, 0),
    pages: Math.max(...pages.map((p) => Math.ceil(p.total / pageSize))),
    warning: warnings.join('；')
  }
}
export async function catalogTags(kind: ResourceKind, source: string): Promise<CatalogTag[]> {
  if (!kinds.has(kind)) throw new Error('资源类型无效')
  const mr = async (): Promise<CatalogTag[]> =>
    (await modrinth<{ name: string; project_type: string }[]>('tag/category'))
      .filter((t) => t.project_type === kind)
      .map((t) => ({ value: t.name, label: t.name }))
  if (source === 'curseforge') return cfTags(kind)
  if (source === 'all' && hasCurseKey()) {
    const entries = await Promise.allSettled([mr(), cfTags(kind)])
    return entries.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  }
  return mr()
}
export async function getProject(id: string): Promise<ResourceProject> {
  if (id.startsWith('cf:')) return cfProject(id.slice(3))
  if (id.startsWith('mr-version:'))
    id = (await modrinth<ApiVersion>('version/' + checkedId(id.slice(11)))).project_id
  const p = await modrinth<{
    id: string
    title: string
    description: string
    icon_url?: string
    downloads: number
  }>('project/' + checkedId(id))
  return {
    id: p.id,
    title: p.title,
    author: 'Modrinth',
    source: 'modrinth',
    description: p.description,
    icon: p.icon_url ?? '',
    downloads: p.downloads
  }
}
export async function resolveResource(versionId: string, fileName: string): Promise<RemoteFile> {
  safeId(fileName)
  if (versionId.startsWith('cf:')) {
    const [, p, id] = versionId.split(':')
    const f = await cfFile(Number(p), Number(id))
    if (f.name !== fileName) throw new Error('资源版本不包含指定文件')
    return f
  }
  const version = await modrinth<ApiVersion>('version/' + checkedId(versionId))
  const f = version.files.find((v) => v.filename === fileName)
  if (!f || !/^[a-f\d]{128}$/i.test(f.hashes.sha512)) throw new Error('资源文件缺少校验信息')
  return { name: f.filename, size: f.size, url: f.url, hashes: f.hashes }
}
export async function downloadResource(
  file: RemoteFile,
  path: string,
  signal?: AbortSignal
): Promise<void> {
  const url = new URL(file.url)
  const hosts = [
    'cdn.modrinth.com',
    'mediafilez.forgecdn.net',
    'edge.forgecdn.net',
    'media.forgecdn.net'
  ]
  const active = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(900000)])
    : AbortSignal.timeout(900000)
  let target = url
  for (let n = 0; n < 6; n++) {
    if (
      target.protocol !== 'https:' ||
      target.port ||
      target.username ||
      target.password ||
      !hosts.includes(target.hostname)
    )
      throw new Error('资源下载地址无效')
    const res = await fetch(target, { redirect: 'manual', signal: active, headers })
    if (![301, 302, 303, 307, 308].includes(res.status)) {
      await writeResource(res, path, file.size, file.hashes, active)
      return
    }
    const location = res.headers.get('location')
    await res.body?.cancel()
    if (!location) break
    target = new URL(location, target)
  }
  throw new Error('资源重定向失败')
}

export async function resourceCompatibility(
  id: string
): Promise<{ gameVersions: string[]; loaders: string[] }> {
  if (id.startsWith('cf:')) {
    const [, project, file] = id.split(':')
    return cfCompatibility(Number(project), Number(file))
  }
  const v = await modrinth<ApiVersion>('version/' + checkedId(id))
  return { gameVersions: v.game_versions, loaders: v.loaders }
}
