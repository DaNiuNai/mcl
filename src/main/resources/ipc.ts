import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  aliasMap,
  setAliases,
  resourceCompatibility,
  catalogTags,
  downloadResource,
  getProject,
  getResourceVersions,
  resolveResource,
  searchResources
} from './catalog'
import { cfWebsite, hasCurseKey, setCurseKey } from './curseforge'
import { dependenciesFor, exportPack, packFiles } from '../modpacks/export'
import { installModpack, packOptions } from '../modpacks/install'
import { lookupMods, modPath, updateMods } from './mod-updates'
import type { Progress } from '../game/install'
import type {
  CatalogSearch,
  PackExportOptions,
  ResourceKind,
  ResourceSource
} from '../../shared/catalog'
import type { LauncherState } from '../../shared/launcher'

export interface ResourceContext {
  state: () => LauncherState
  window: () => BrowserWindow | null
  workDir: () => string
  runTask: (
    label: string,
    work: (progress: Progress, signal: AbortSignal) => Promise<string | void>
  ) => Promise<void>
  runTransfer: ResourceContext['runTask']
  refresh: () => Promise<void>
  activateDirectory?: (root: string) => Promise<void>
}
const folders: Partial<Record<ResourceKind, string>> = {
  mod: 'mods',
  resourcepack: 'resourcepacks',
  shader: 'shaderpacks',
  datapack: 'saves'
}
export function registerResources(c: ResourceContext): void {
  function bound<A extends unknown[], T>(name: string, fn: (...args: A) => Promise<T> | T): void {
    ipcMain.handle(name, (event, ...args) => {
      const w = c.window()
      if (
        !w ||
        w.isDestroyed() ||
        event.sender !== w.webContents ||
        event.senderFrame !== w.webContents.mainFrame
      )
        throw new Error('窗口请求无效')
      return fn(...(args as A))
    })
  }
  const window = (): BrowserWindow => c.window()!
  function instance(id: string, requireSelected = true): { root: string; work: string } {
    const s = c.state()
    const version = s.versions.find((v) => v.id === id)
    if (!version || (requireSelected && id !== s.selected))
      throw new Error('当前实例已切换，请重新选择')
    const root = s.settings.gameDir
    return {
      root,
      work: (version.isolated ?? s.settings.isolated) ? join(root, 'versions', id) : root
    }
  }
  async function suggested(
    kind: ResourceKind | undefined,
    id: string,
    name: string
  ): Promise<string> {
    if (!kind || !folders[kind]) return name
    const s = c.state()
    const ordered = [...s.versions].sort(
      (a, b) => Number(b.id === s.selected) - Number(a.id === s.selected)
    )
    // Limit compatibility lookups to version profiles already found by the launcher.
    const platformVersion = await resourceCompatibility(id)
    for (const v of ordered) {
      const deps = await dependenciesFor(s.settings.gameDir, v.id).catch(() => undefined)
      if (
        !deps ||
        (platformVersion.gameVersions.length &&
          !platformVersion.gameVersions.includes(deps.minecraft))
      )
        continue
      const loader = deps['fabric-loader']
        ? 'fabric'
        : deps['quilt-loader']
          ? 'quilt'
          : deps.forge
            ? 'forge'
            : deps.neoforge
              ? 'neoforge'
              : ''
      if (
        kind === 'mod' &&
        platformVersion.loaders.length &&
        !platformVersion.loaders.includes(loader)
      )
        continue
      const work =
        (v.isolated ?? s.settings.isolated)
          ? join(s.settings.gameDir, 'versions', v.id)
          : s.settings.gameDir
      const dir = join(work, folders[kind]!)
      await mkdir(dir, { recursive: true })
      return join(dir, name)
    }
    return name
  }
  async function save(
    kind: ResourceKind | undefined,
    id: string,
    name: string
  ): Promise<string | null> {
    const remote = await resolveResource(id, name)
    const dest = await dialog.showSaveDialog(window(), {
      title: '保存资源文件',
      defaultPath: await suggested(kind, id, name).catch(() => name)
    })
    if (dest.canceled || !dest.filePath) return null
    const path = dest.filePath
    await c.runTransfer('下载 ' + name, async (progress, signal) => {
      const temp = join(dirname(path), '.resource-' + randomUUID())
      try {
        progress({ stage: '下载并校验 ' + name, completed: 0, total: 1 })
        await downloadResource(remote, temp, signal)
        signal.throwIfAborted()
        await rename(temp, path)
        progress({ stage: '保存文件', completed: 1, total: 1 })
      } finally {
        await rm(temp, { force: true })
      }
    })
    return path
  }
  const aliasPath = join(app.getPath('userData'), 'resource-names.json')
  const ready = readFile(aliasPath, 'utf8')
    .then((s) => setAliases(aliasMap(JSON.parse(s))))
    .catch(() => undefined)
  bound('resources:aliases', async () => {
    await ready
    const r = await dialog.showOpenDialog(window(), {
      title: '导入中文资源名称映射',
      filters: [{ name: '中文名称映射', extensions: ['json'] }],
      properties: ['openFile']
    })
    if (r.canceled || !r.filePaths.length) return null
    if ((await stat(r.filePaths[0])).size > 8 * 1024 * 1024) throw new Error('映射文件超过 8 MB')
    const map = aliasMap(JSON.parse(await readFile(r.filePaths[0], 'utf8')))
    const tmp = aliasPath + '.' + randomUUID()
    try {
      await writeFile(tmp, JSON.stringify(map), { flag: 'wx' })
      await rename(tmp, aliasPath)
      setAliases(map)
    } finally {
      await rm(tmp, { force: true })
    }
    return Object.keys(map).length
  })
  bound('catalog:search', async (options: CatalogSearch) => {
    await ready
    return searchResources(options)
  })
  bound('catalog:versions', (id: string, gameVersion?: string, loader?: string) =>
    getResourceVersions(id, gameVersion, loader)
  )
  bound('catalog:save', (id: string, name: string) => save(undefined, id, name))
  bound('resources:save', save)
  bound('resources:keyStatus', hasCurseKey)
  bound('resources:currentFilter', async () => {
    const state = c.state()
    const { root } = instance(state.selected)
    const deps = await dependenciesFor(root, state.selected)
    return {
      gameVersion: deps.minecraft,
      loader: deps['fabric-loader']
        ? 'fabric'
        : deps['quilt-loader']
          ? 'quilt'
          : deps.forge
            ? 'forge'
            : deps.neoforge
              ? 'neoforge'
              : ''
    }
  })
  bound('resources:key', (key: string) => setCurseKey(key))
  bound('resources:tags', (kind: ResourceKind, source: ResourceSource) => catalogTags(kind, source))
  bound('resources:project', getProject)
  bound('resources:web', async (id: string) => {
    const link = id.startsWith('cf:')
      ? await cfWebsite(id.slice(3))
      : /^[a-zA-Z0-9_-]{1,96}$/.test(id)
        ? 'https://modrinth.com/project/' + id
        : undefined
    if (!link) throw new Error('资源编号无效')
    await shell.openExternal(link)
  })
  bound('resources:shared', (id: string) => {
    const { work, root } = instance(id, false)
    return work === root
  })
  bound('resources:installPack', async (id: string, name: string) => {
    if (!/\.(zip|mrpack)$/i.test(name)) throw new Error('请选择整合包文件')
    const root = c.state().settings.gameDir
    await c.runTask('安装 ' + name, async (progress, signal) => {
      const remote = await resolveResource(id, name)
      await mkdir(root, { recursive: true })
      const tmp = await mkdtemp(join(root, '.online-pack-'))
      try {
        const path = join(tmp, basename(name))
        progress({ stage: '下载安装包', completed: 0, total: 1 })
        await downloadResource(remote, path, signal)
        return await installModpack(
          root,
          path,
          progress,
          signal,
          packOptions(window(), c.state().settings.javaPath, c.activateDirectory)
        )
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
    })
  })
  bound('resources:files', (id: string) => packFiles(instance(id, false).work))
  bound('resources:export', async (id: string, options: PackExportOptions) => {
    const { root, work } = instance(id, false)
    const result = await dialog.showSaveDialog(window(), {
      title: '导出 Modrinth 整合包',
      defaultPath: id + '.mrpack',
      filters: [{ name: 'Modrinth 整合包', extensions: ['mrpack'] }]
    })
    if (result.canceled || !result.filePath) return false
    const target = result.filePath
    await c.runTask('导出 ' + id, async (progress, signal) => {
      const tmp = join(dirname(target), '.export-' + randomUUID())
      try {
        await exportPack(root, id, work, tmp, options, progress, signal)
        signal.throwIfAborted()
        await rename(tmp, target)
      } finally {
        await rm(tmp, { force: true })
      }
    })
    return true
  })
  bound('resources:preset', async (opts?: PackExportOptions) => {
    if (opts) {
      const r = await dialog.showSaveDialog(window(), {
        defaultPath: 'pack-export.json',
        filters: [{ name: '导出配置', extensions: ['json'] }]
      })
      if (!r.canceled && r.filePath) await writeFile(r.filePath, JSON.stringify(opts, null, 2))
      return null
    }
    const r = await dialog.showOpenDialog(window(), {
      properties: ['openFile'],
      filters: [{ name: '导出配置', extensions: ['json'] }]
    })
    if (r.canceled || !r.filePaths.length) return null
    if ((await stat(r.filePaths[0])).size > 8 * 1024 * 1024) throw new Error('导出配置过大')
    const v = JSON.parse(await readFile(r.filePaths[0], 'utf8')) as PackExportOptions
    if (
      !v ||
      ![v.name, v.version, v.summary].every((t) => typeof t === 'string') ||
      !Array.isArray(v.files) ||
      !v.files.every((f) => typeof f === 'string') ||
      typeof v.bundle !== 'boolean'
    )
      throw new Error('导出配置格式无效')
    return v
  })
  bound('resources:lookupMods', async (id: string, names: string[]) => {
    const { root, work } = instance(id)
    return lookupMods(root, id, work, names)
  })
  const locked = new Set<string>()
  bound('resources:batchMods', async (id: string, names: string[], action: string) => {
    const { root, work } = instance(id)
    if (locked.has(work)) throw new Error('当前实例的模组管理操作未结束')
    if (
      !Array.isArray(names) ||
      !names.length ||
      !['enable', 'disable', 'delete', 'update'].includes(action)
    )
      throw new Error('无效的模组操作')
    locked.add(work)
    try {
      const items = [...new Set(names)]
      const paths = await Promise.all(items.map((n) => modPath(work, n)))
      if (action === 'update') {
        await c.runTask('更新模组 · ' + id, (progress, signal) =>
          updateMods(root, id, work, items, progress, signal)
        )
        return
      }
      if (action === 'delete') {
        const result = await dialog.showMessageBox(window(), {
          type: 'question',
          message: `将选中的 ${items.length} 个模组移入废纸篓？`,
          detail: items.slice(0, 8).join('\n'),
          buttons: ['取消', '移入废纸篓'],
          defaultId: 0,
          cancelId: 0
        })
        if (result.response !== 1) return
        for (const path of paths) await shell.trashItem(path)
        return
      }
      const linked: { source: string; destination: string }[] = []
      try {
        for (const source of paths) {
          const disabled = source.toLowerCase().endsWith('.disabled')
          if (disabled === (action === 'disable')) continue
          const destination = action === 'disable' ? source + '.disabled' : source.slice(0, -9)
          await link(source, destination)
          linked.push({ source, destination })
        }
      } catch (e) {
        for (const f of linked) await unlink(f.destination)
        throw e
      }
      for (const f of linked) await unlink(f.source)
    } finally {
      locked.delete(work)
    }
  })
}
