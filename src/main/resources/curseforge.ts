import type {
  CatalogPage,
  CatalogSearch,
  CatalogTag,
  ResourceKind,
  ResourceProject,
  ResourceVersion
} from '../../shared/catalog'
export interface RemoteFile {
  name: string
  size: number
  url: string
  hashes: { sha1?: string; sha512?: string }
}
interface CFMod {
  id: number
  name: string
  summary: string
  authors: { name: string }[]
  logo?: { thumbnailUrl: string }
  downloadCount: number
  links?: { websiteUrl?: string }
  allowModDistribution?: boolean
  classId: number
}
interface CFFile {
  id: number
  modId: number
  fileName: string
  fileLength: number
  displayName: string
  fileDate: string
  gameVersions: string[]
  downloadUrl: string | null
  hashes: { algo: number; value: string }[]
  dependencies: { modId: number; relationType: number }[]
}
interface Page<T> {
  data: T
  pagination?: { totalCount: number; resultCount: number }
}
const classes: Record<ResourceKind, number> = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  datapack: 6945,
  shader: 6552
}
const loaders: Record<string, number> = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 }
let sessionKey = ''
export function setCurseKey(key: string): void {
  if (typeof key !== 'string' || key.length > 512 || /[^\x21-\x7e]/u.test(key))
    throw new Error('API Key 格式无效')
  sessionKey = key
  modCache.clear()
}
export function hasCurseKey(): boolean {
  return !!(sessionKey || process.env.MCL_CURSEFORGE_API_KEY)
}
async function api<T>(
  path: string,
  params?: URLSearchParams,
  method = 'GET',
  body?: unknown
): Promise<Page<T>> {
  const key = sessionKey || process.env.MCL_CURSEFORGE_API_KEY
  if (!key)
    throw new Error(
      '请在下载中心填写自己的 CurseForge API Key，或设置 MCL_CURSEFORGE_API_KEY 后重启。'
    )
  const url = new URL(path, 'https://api.curseforge.com/v1/')
  if (params) url.search = params.toString()
  const res = await fetch(url, {
    method,
    redirect: 'error',
    headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000)
  })
  if (!res.ok) {
    const message =
      res.status === 401
        ? 'CurseForge API Key 未通过验证'
        : `CurseForge 请求失败（HTTP ${res.status}）`
    throw Object.assign(new Error(message), { status: res.status })
  }
  return res.json()
}
export function cfNumber(id: string | number): number {
  const n = Number(id)
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('CurseForge 资源编号无效')
  return n
}
function project(v: CFMod): ResourceProject {
  return {
    id: 'cf:' + v.id,
    title: v.name,
    description: v.summary,
    source: 'curseforge',
    icon: v.logo?.thumbnailUrl ?? '',
    author: v.authors.map((a) => a.name).join(', '),
    downloads: v.downloadCount
  }
}
export async function cfProject(id: string): Promise<ResourceProject> {
  return project((await api<CFMod>('mods/' + cfNumber(id))).data)
}
export async function cfTags(kind: ResourceKind): Promise<CatalogTag[]> {
  const result = await api<{ id: number; name: string }[]>(
    'categories',
    new URLSearchParams({ gameId: '432', classId: String(classes[kind]) })
  )
  return result.data.map((v) => ({ value: 'cf:' + v.id, label: v.name }))
}
export async function cfSearch(s: CatalogSearch): Promise<CatalogPage> {
  const params = new URLSearchParams({
    gameId: '432',
    classId: String(classes[s.kind]),
    sortField: String({ downloads: 6, updated: 3, relevance: 1 }[s.sort]),
    sortOrder: 'desc',
    index: String((s.page - 1) * 12),
    pageSize: '12',
    searchFilter: s.query
  })
  if (s.gameVersion) params.set('gameVersion', s.gameVersion)
  if (s.loader && loaders[s.loader]) params.set('modLoaderType', String(loaders[s.loader]))
  if (s.tag?.startsWith('cf:')) params.set('categoryId', String(cfNumber(s.tag.slice(3))))
  const r = await api<CFMod[]>('mods/search', params)
  return { projects: r.data.map(project), total: r.pagination?.totalCount ?? r.data.length }
}
function version(f: CFFile): ResourceVersion {
  return {
    id: `cf:${f.modId}:${f.id}`,
    name: f.displayName,
    number: f.fileName,
    published: f.fileDate,
    gameVersions: f.gameVersions.filter((v) => !loaders[v.toLowerCase()]),
    loaders: f.gameVersions.map((v) => v.toLowerCase()).filter((v) => !!loaders[v]),
    files: [{ name: f.fileName, size: f.fileLength }],
    dependencies: f.dependencies
      .filter((d) => [2, 3].includes(d.relationType))
      .map((d) => ({
        id: 'cf:' + d.modId,
        title: 'CurseForge #' + d.modId,
        required: d.relationType === 3
      }))
  }
}
export async function cfVersions(
  id: string,
  gameVersion: string,
  loader: string
): Promise<ResourceVersion[]> {
  const params = new URLSearchParams({ pageSize: '50' })
  if (gameVersion) params.set('gameVersion', gameVersion)
  if (loader && loaders[loader]) params.set('modLoaderType', String(loaders[loader]))
  const out: ResourceVersion[] = []
  for (let i = 0; i < 10000; i += 50) {
    params.set('index', String(i))
    const page = await api<CFFile[]>(`mods/${cfNumber(id)}/files`, params)
    out.push(...page.data.map(version))
    if (page.data.length < 50 || out.length >= (page.pagination?.totalCount ?? 0)) break
  }
  return out
}
export class ManualCurseFile extends Error {
  constructor(
    readonly file: RemoteFile,
    readonly projectId: number,
    readonly fileId: number
  ) {
    super('CurseForge 未开放这个文件的第三方下载，请通过作者项目页取得：' + file.name)
  }
}
const modCache = new Map<number, { at: number; data: CFMod }>()
async function modInfo(id: number): Promise<CFMod> {
  cfNumber(id)
  const cached = modCache.get(id)
  if (cached && Date.now() - cached.at < 60000) return cached.data
  const data = (await api<CFMod>('mods/' + id)).data
  if (!data || data.id !== id) throw new Error('CurseForge 项目信息无效')
  if (modCache.size > 256) modCache.clear()
  modCache.set(id, { at: Date.now(), data })
  return data
}
export interface CursePackMetadata {
  projects: Map<number, CFMod>
  files: Map<number, CFFile>
}
export async function cfPackMetadata(
  entries: { projectID: number; fileID: number }[],
  signal?: AbortSignal
): Promise<CursePackMetadata> {
  const result: CursePackMetadata = { projects: new Map(), files: new Map() }
  // The public bulk endpoints accept batches of project and file IDs without one request per mod.
  for (let i = 0; i < entries.length; i += 50) {
    signal?.throwIfAborted()
    const part = entries.slice(i, i + 50)
    const [projects, files] = await Promise.all([
      api<CFMod[]>('mods', undefined, 'POST', {
        modIds: [...new Set(part.map((f) => cfNumber(f.projectID)))]
      }),
      api<CFFile[]>('mods/files', undefined, 'POST', {
        fileIds: [...new Set(part.map((f) => cfNumber(f.fileID)))]
      })
    ])
    for (const v of projects.data) result.projects.set(v.id, v)
    for (const v of files.data) result.files.set(v.id, v)
  }
  return result
}
export async function cfFile(
  projectId: number,
  fileId: number,
  known?: CursePackMetadata
): Promise<RemoteFile> {
  const [p, data] = await Promise.all([
    known?.projects.get(projectId) ?? modInfo(projectId),
    known?.files.get(fileId) ??
      api<CFFile>(`mods/${cfNumber(projectId)}/files/${cfNumber(fileId)}`).then((r) => r.data)
  ])
  if (data.id !== fileId || data.modId !== projectId) throw new Error('CurseForge 文件编号不匹配')
  const hash = data.hashes.find((h) => h.algo === 1)?.value
  if (!hash || !/^[a-f\d]{40}$/i.test(hash)) throw new Error('CurseForge 资源缺少有效的 SHA-1')
  const file = {
    name: data.fileName,
    size: data.fileLength,
    url: data.downloadUrl ?? '',
    hashes: { sha1: hash }
  }
  if (p.allowModDistribution === false) throw new ManualCurseFile(file, projectId, fileId)
  if (!file.url) {
    try {
      file.url = (await api<string>(`mods/${projectId}/files/${fileId}/download-url`)).data
    } catch (error) {
      if (![403, 404].includes((error as { status?: number }).status ?? 0)) throw error
    }
  }
  if (!file.url) throw new ManualCurseFile(file, projectId, fileId)
  return file
}
export async function cfFingerprint(
  value: number
): Promise<{ projectId: string; version: string } | undefined> {
  const data = (
    await api<{ exactMatches: { id: number; file: CFFile }[] }>(
      'fingerprints/432',
      undefined,
      'POST',
      { fingerprints: [value] }
    )
  ).data.exactMatches[0]
  return data && { projectId: 'cf:' + data.id, version: version(data.file).id }
}

export async function cfClass(id: number): Promise<number> {
  return (await modInfo(cfNumber(id))).classId
}

export async function cfCompatibility(project: number, id: number): Promise<ResourceVersion> {
  return version((await api<CFFile>(`mods/${cfNumber(project)}/files/${cfNumber(id)}`)).data)
}

export async function cfWebsite(id: string): Promise<string> {
  const p = await modInfo(cfNumber(id))
  const url = new URL(p.links?.websiteUrl || 'https://www.curseforge.com/minecraft')
  if (url.origin !== 'https://www.curseforge.com' || url.username || url.password)
    throw new Error('项目主页地址无效')
  return url.href
}
