import { BrowserWindow, dialog, ipcMain, net } from 'electron'
import { randomUUID } from 'node:crypto'
import { rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { writeResource } from './resource-file'

import type { CatalogSearch, CatalogPage, ResourceVersion } from '../shared/catalog'
import type { IpcMainInvokeEvent } from 'electron'

interface ApiVersion {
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

async function request<T>(path: string, params?: URLSearchParams): Promise<T> {
  const url = new URL(path, 'https://api.modrinth.com/v2/')
  if (params) url.search = params.toString()
  const response = await net.fetch(url.toString(), { headers, signal: AbortSignal.timeout(25_000) })
  if (!response.ok) {
    if (response.status === 429) throw new Error('Modrinth 的请求过于频繁，请稍后重试。')
    throw new Error(`Modrinth 请求失败（HTTP ${response.status}）`)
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

async function searchResources(options: CatalogSearch): Promise<CatalogPage> {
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
  const data = await request<{ hits: ApiProject[]; total_hits: number }>(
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
      author: hit.author,
      description: hit.description,
      icon: hit.icon_url?.startsWith('https://cdn.modrinth.com/') ? hit.icon_url : '',
      downloads: hit.downloads
    })),
    total: data.total_hits
  }
}

async function getResourceVersions(
  projectId: string,
  gameVersion = '',
  loader = ''
): Promise<ResourceVersion[]> {
  const params = new URLSearchParams({ include_changelog: 'false' })
  if (gameVersion) params.set('game_versions', JSON.stringify([filterValue(gameVersion)]))
  if (loader) params.set('loaders', JSON.stringify([filterValue(loader)]))
  const versions = await request<ApiVersion[]>(`project/${checkedId(projectId)}/version`, params)
  return versions.map((v) => ({
    id: v.id,
    name: v.name,
    number: v.version_number,
    published: v.date_published,
    gameVersions: v.game_versions,
    loaders: v.loaders,
    files: [...v.files]
      .sort((a, b) => Number(b.primary) - Number(a.primary))
      .map((file) => ({ name: file.filename, size: file.size }))
  }))
}

async function saveResource(
  window: BrowserWindow,
  versionId: string,
  fileName: string
): Promise<string | null> {
  const version = await request<ApiVersion>(`version/${checkedId(versionId)}`)
  const file = version.files.find((entry) => entry.filename === fileName)
  if (
    !file ||
    basename(fileName) !== fileName ||
    fileName.includes('\\') ||
    fileName.includes(':') ||
    Array.from(fileName).some((c) => c.charCodeAt(0) < 32)
  ) {
    throw new Error('资源文件名无效。')
  }
  const url = new URL(file.url)
  if (url.origin !== 'https://cdn.modrinth.com' || !/^[a-f\d]{128}$/i.test(file.hashes.sha512)) {
    throw new Error('资源文件缺少可信的下载地址或校验值。')
  }
  const result = await dialog.showSaveDialog(window, {
    title: '保存资源文件',
    defaultPath: fileName
  })
  if (result.canceled || !result.filePath) return null
  const destination = result.filePath
  const temporary = join(dirname(destination), `.mcl-${randomUUID()}.part`)
  try {
    const response = await net.fetch(url.toString(), {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(15 * 60_000)
    })
    await writeResource(response, temporary, file.size, file.hashes)
    await rename(temporary, destination)
    return destination
  } finally {
    await rm(temporary, { force: true })
  }
}

export function registerCatalogIpc(getWindow: () => BrowserWindow | null): void {
  function fromLauncher(event: IpcMainInvokeEvent): BrowserWindow {
    const window = getWindow()
    if (
      !window ||
      window.isDestroyed() ||
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame
    ) {
      throw new Error('无效的窗口请求。')
    }
    return window
  }

  ipcMain.handle('catalog:search', (event, options: CatalogSearch) => {
    fromLauncher(event)
    return searchResources(options)
  })
  ipcMain.handle(
    'catalog:versions',
    (event, projectId: string, gameVersion?: string, loader?: string) => {
      fromLauncher(event)
      return getResourceVersions(projectId, gameVersion, loader)
    }
  )
  ipcMain.handle('catalog:save', (event, versionId: string, fileName: string) =>
    saveResource(fromLauncher(event), versionId, fileName)
  )
}
