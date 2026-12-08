import { createHash } from 'node:crypto'
import type { ComponentBuild, ComponentKind } from '../../shared/components'
import { request } from '../game/install'
import { safeId } from '../game/metadata'
import type { Version, Download } from '../game/metadata'

export type PrismKind = 'forge' | 'neoforge' | 'liteloader'
const prismIds = {
  forge: 'net.minecraftforge',
  neoforge: 'net.neoforged',
  liteloader: 'com.mumfrey.liteloader'
}
const cache = new Map<string, { expires: number; value: unknown }>()
async function cached<T>(url: string, load: () => Promise<T>): Promise<T> {
  const stored = cache.get(url)
  if (stored && stored.expires > Date.now()) return stored.value as T
  const result = await load()
  if (cache.size > 120) cache.delete(cache.keys().next().value!)
  cache.set(url, { expires: Date.now() + 300_000, value: result })
  return result
}
async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
  return cached(url, async () => (await (await request(url, signal)).json()) as T)
}
interface PrismEntry {
  version: string
  recommended?: boolean
  sha256: string
  requires?: { uid: string; equals?: string }[]
}
const prismUrl = (kind: PrismKind): string =>
  'https://meta.prismlauncher.org/v1/' + prismIds[kind] + '/'
async function prismEntries(
  kind: PrismKind,
  game: string,
  signal?: AbortSignal
): Promise<PrismEntry[]> {
  const { versions } = await json<{ versions: PrismEntry[] }>(prismUrl(kind) + 'index.json', signal)
  return versions.filter((v) =>
    v.requires?.some((r) => r.uid === 'net.minecraft' && r.equals === game)
  )
}
export interface PrismProfile {
  mainClass: string
  libraries: NonNullable<Version['libraries']>
  mavenFiles?: { name: string; downloads?: { artifact: Download } }[]
  '+tweakers'?: string[]
  jarMods?: { name: string; downloads: { artifact: Download } }[]
}
export async function prismProfile(
  kind: PrismKind,
  game: string,
  build: string,
  signal?: AbortSignal
): Promise<PrismProfile> {
  const entry = (await prismEntries(kind, game, signal)).find((v) => v.version === build)
  if (!entry) throw new Error('该加载器未发布匹配 Minecraft ' + game + ' 的指定版本')
  const url = prismUrl(kind) + encodeURIComponent(safeId(build)) + '.json'
  const bytes = Buffer.from(await (await request(url, signal)).arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256)
    throw new Error('组件元数据校验失败')
  return JSON.parse(bytes.toString('utf8'))
}
export interface ModrinthBuild {
  id: string
  version_number: string
  name: string
  files: {
    url: string
    filename: string
    size: number
    primary: boolean
    hashes: { sha1: string }
  }[]
}
export async function fabricApiVersions(
  game: string,
  signal?: AbortSignal
): Promise<ModrinthBuild[]> {
  const params = new URLSearchParams({
    game_versions: JSON.stringify([game]),
    loaders: '["fabric"]'
  })
  return json<ModrinthBuild[]>(
    'https://api.modrinth.com/v2/project/P7dR8mSH/version?' + params,
    signal
  )
}
export async function optifineBuilds(
  game: string,
  signal?: AbortSignal
): Promise<ComponentBuild[]> {
  const html = await cached(
    'optifine:downloads',
    async () => await (await request('https://optifine.net/downloads', signal)).text()
  )
  const builds = new Map<string, ComponentBuild>()
  for (const [row] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const jar = row.match(/(?:preview_)?OptiFine_[a-z0-9_.-]+\.jar/i)?.[0]
    if (!jar || !jar.replace(/^preview_/, '').startsWith('OptiFine_' + game + '_')) continue
    const forge = row
      .match(/class=['"]colForge['"][^>]*>([\s\S]*?)<\/td>/i)?.[1]
      ?.replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim()
    builds.set(jar, {
      id: jar,
      label: jar.replace(/^.*?_HD_/, 'HD_').replace(/\.jar$/, ''),
      note: forge || undefined
    })
  }
  return [...builds.values()]
}
export async function listComponents(game: string, kind: ComponentKind): Promise<ComponentBuild[]> {
  safeId(game)
  if (kind === 'forge' || kind === 'neoforge' || kind === 'liteloader')
    return (await prismEntries(kind, game)).map((v) => ({
      id: v.version,
      label: v.version,
      recommended: v.recommended
    }))
  if (kind === 'optifine') return optifineBuilds(game)
  if (kind === 'fabricApi')
    return (await fabricApiVersions(game)).map((v) => ({ id: v.id, label: v.version_number }))
  if (kind === 'optifabric') return []
  if (kind !== 'fabric' && kind !== 'quilt') throw new Error('未知游戏组件')
  const url =
    (kind === 'fabric' ? 'https://meta.fabricmc.net/v2' : 'https://meta.quiltmc.org/v3') +
    '/versions/loader/' +
    encodeURIComponent(game)
  const rows = await json<{ loader: { version: string; stable?: boolean } }[]>(url)
  return rows.map((v) => ({
    id: v.loader.version,
    label: v.loader.version,
    recommended: v.loader.stable ?? !v.loader.version.includes('-')
  }))
}

export async function officialVersion(
  game: string
): Promise<Version & { downloads: { client: Download; server?: Download } }> {
  const url = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
  const { versions } = await json<{ versions: { id: string; url: string; sha1: string }[] }>(url)
  const entry = versions.find((v) => v.id === safeId(game))
  if (!entry) throw new Error('未找到该官方版本')
  const bytes = Buffer.from(await (await request(entry.url)).arrayBuffer())
  if (createHash('sha1').update(bytes).digest('hex') !== entry.sha1)
    throw new Error('游戏元数据校验失败')
  return JSON.parse(bytes.toString('utf8'))
}
export async function gameChangelog(game: string): Promise<string> {
  const base = 'https://launchercontent.mojang.com/v2/'
  const { entries } = await json<{ entries: { version: string; contentPath: string }[] }>(
    base + 'javaPatchNotes.json'
  )
  const note = entries.find((n) => n.version === game)
  if (!note) throw new Error('Mojang 没有为该版本提供更新日志。')
  if (!/^javaPatchNotes\/[\w.-]+\.json$/.test(note.contentPath)) throw new Error('更新日志路径无效')
  const { body, title } = await json<{ body: string; title: string }>(base + note.contentPath)
  return (
    title +
    '\n\n' +
    body
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<\/(?:li|p|h[1-6])>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  )
}
