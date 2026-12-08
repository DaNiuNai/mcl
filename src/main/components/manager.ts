import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type {
  ComponentBuild,
  ComponentFile,
  ComponentKind,
  ComponentSelection
} from '../../shared/components'
import type { LauncherState } from '../../shared/launcher'
import { installVersion, installFabric, obtain } from '../game/install'
import type { Progress } from '../game/install'
import {
  installForgeLoader,
  installLiteLoader,
  installOptiFineProfile,
  installQuilt,
  resolveOptiFine
} from './loaders'
import {
  fabricApiVersions,
  gameChangelog,
  listComponents,
  officialVersion,
  optifineBuilds
} from './catalog'
import { localVersion, safeId } from '../game/metadata'
import type { Version } from '../game/metadata'
import { ZipArchive } from '../archives/zip-reader'
import { versionActive } from '../game/launch'
import { combineLiteLoader } from './installers'
import { cfFile, cfVersions } from '../resources/curseforge'

interface ComponentsContext {
  state: () => LauncherState
  window: () => BrowserWindow | null
  workDir: () => string
  runTransfer?: (
    label: string,
    work: (progress: Progress, signal: AbortSignal) => Promise<string | void>
  ) => Promise<void>
  runTask: (
    label: string,
    work: (progress: Progress, signal: AbortSignal) => Promise<string | void>
  ) => Promise<void>
}
interface ManagedFile {
  kind?: 'fabricApi' | 'optifine' | 'optifabric'
  name: string
  sha1: string
}
interface RecordFile {
  selection: ComponentSelection
  source: string
  isolated: boolean
  mods: ManagedFile[]
}
const recordName = '.fangjing-components.json'

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha1')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
async function readRecord(root: string, id: string): Promise<RecordFile | undefined> {
  try {
    return JSON.parse(await readFile(join(root, 'versions', safeId(id), recordName), 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

export async function componentSetup(root: string, id: string): Promise<ComponentSelection> {
  const stored = await readRecord(root, id)
  if (stored) return { ...stored.selection, editing: id, name: id }
  const original = await localVersion(root, id)
  const libraries = original.libraries ?? []
  const args = (original.arguments?.game ?? []).filter(
    (arg): arg is string => typeof arg === 'string'
  )
  const flag = (name: string): string | undefined => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : undefined
  }
  const game =
    flag('--fml.mcVersion') ??
    (original.jar && original.jar !== id ? original.jar : (original.inheritsFrom ?? id))
  const selection: ComponentSelection = {
    game,
    name: id,
    editing: id,
    loader: 'vanilla',
    build: ''
  }
  const opti = libraries.find((l) => l.name.startsWith('optifine:OptiFine:'))?.name.split(':')[2]
  if (opti)
    selection.optifine = (opti.includes('_pre') ? 'preview_' : '') + 'OptiFine_' + opti + '.jar'
  const lite = libraries
    .find((l) => l.name.startsWith('com.mumfrey:liteloader:'))
    ?.name.split(':')[2]
  const neo =
    flag('--fml.neoForgeVersion') ||
    (libraries.some((l) => l.name.startsWith('net.neoforged.'))
      ? flag('--fml.forgeVersion')
      : undefined)
  const forge = flag('--fml.forgeVersion')
  if (neo || forge) {
    selection.loader = neo ? 'neoforge' : 'forge'
    selection.build = neo || forge!
  } else {
    const candidates = [
      ['neoforge', 'net.neoforged:neoforge:'],
      ['neoforge', 'net.neoforged:forge:'],
      ['forge', 'net.minecraftforge:forge:'],
      ['fabric', 'net.fabricmc:fabric-loader:'],
      ['quilt', 'org.quiltmc:quilt-loader:'],
      ['liteloader', 'com.mumfrey:liteloader:']
    ] as const
    for (const [family, prefix] of candidates) {
      const lib = libraries.find((l) => l.name.startsWith(prefix))
      if (lib) {
        selection.loader = family
        const build = lib.name.split(':')[2]
        selection.build =
          (family === 'forge' || family === 'neoforge') && build.startsWith(game + '-')
            ? build.slice(game.length + 1)
            : build
        break
      }
    }
    if (selection.loader === 'vanilla' && id.startsWith(game + '-forge-') && original.jar === id) {
      selection.loader = 'forge'
      selection.build = id.slice((game + '-forge-').length)
    }
  }
  if (selection.loader === 'forge' && lite) selection.liteAddon = lite
  return selection
}
function validChoice(s: ComponentSelection): void {
  safeId(s.game)
  if (s.name) safeId(s.name)
  if (s.editing && safeId(s.editing) !== s.name) throw new Error('修改组件时请保留实例名称')
  if (!['vanilla', 'forge', 'neoforge', 'fabric', 'quilt', 'liteloader'].includes(s.loader))
    throw new Error('未知加载器')
  if (s.loader !== 'vanilla' && !s.build) throw new Error('请选择加载器版本')
  if (s.liteAddon && s.loader !== 'forge')
    throw new Error('附加 LiteLoader 只可与兼容的 Forge 合用')
  if (s.fabricApi && !['fabric', 'quilt'].includes(s.loader))
    throw new Error('Fabric API 需要 Fabric 或 Quilt')
  if (s.optifabric && (!s.optifine || s.loader !== 'fabric'))
    throw new Error('OptiFabric 需要同时安装 Fabric 和 OptiFine')
  if (s.optifine && s.loader === 'fabric' && !s.optifabric)
    throw new Error('在 Fabric 上使用 OptiFine 需要选择 OptiFabric')
  if (s.optifine && !['vanilla', 'fabric', 'forge', 'liteloader'].includes(s.loader))
    throw new Error('所选加载器不支持此 OptiFine 组合')
}
function localFile(root: string, value: string | undefined): string | undefined {
  if (!value?.startsWith('local:')) return undefined
  const match = /^local:([a-f\d]{40}):(.+)$/.exec(value)
  if (!match) throw new Error('本地组件编号无效')
  return join(root, '.fangjing-installers', 'local', match[1], safeId(match[2]))
}
async function pickLocal(
  ctx: ComponentsContext,
  kind: ComponentKind,
  game: string
): Promise<ComponentFile | null> {
  if (!['forge', 'neoforge', 'optifine', 'optifabric', 'liteloader'].includes(kind))
    throw new Error('该类型不支持本地文件')
  safeId(game)
  const win = ctx.window()
  if (!win) throw new Error('窗口已关闭')
  const picked = await dialog.showOpenDialog(win, {
    title: '选择可信来源的 ' + kind + ' JAR',
    properties: ['openFile'],
    filters: [{ name: 'Java 归档', extensions: ['jar'] }]
  })
  if (picked.canceled || !picked.filePaths[0]) return null
  const original = picked.filePaths[0],
    label = safeId(basename(original))
  if ((await stat(original)).size > 256 * 1024 ** 2) throw new Error('组件安装文件过大')
  const hash = await hashFile(original),
    token = 'local:' + hash + ':' + label
  const target = localFile(ctx.state().settings.gameDir, token)!
  await mkdir(dirname(target), { recursive: true })
  const temp = target + '.' + randomUUID() + '.part'
  try {
    await copyFile(original, temp)
    if ((await hashFile(temp)) !== hash) throw new Error('所选文件已改变')
    await rename(temp, target)
  } finally {
    await rm(temp, { force: true })
  }
  return { token, label }
}
async function optifabricVersions(game: string): Promise<ComponentBuild[]> {
  return (await cfVersions('322385', game, 'fabric')).map((v) => ({ id: v.id, label: v.name }))
}
async function addMods(
  root: string,
  s: ComponentSelection,
  stage: string,
  signal: AbortSignal
): Promise<ManagedFile[]> {
  const paths: { kind: ManagedFile['kind']; path: string }[] = []
  if (s.fabricApi) {
    const choices = await fabricApiVersions(s.game, signal)
    const version = choices.find((v) => v.id === s.fabricApi)
    const f = version?.files.find((f) => f.primary) ?? version?.files[0]
    if (!f?.hashes.sha1) throw new Error('没有兼容的 Fabric API 版本')
    const path = join(stage, safeId(f.filename))
    await obtain({ path, download: { url: f.url, size: f.size, sha1: f.hashes.sha1 } }, signal)
    paths.push({ kind: 'fabricApi', path })
  }
  if (s.optifine && (s.loader === 'forge' || s.loader === 'fabric')) {
    if (s.loader === 'forge' && !localFile(root, s.optifine)) {
      const info = (await optifineBuilds(s.game, signal)).find((o) => o.id === s.optifine)
      const compatible = info?.note?.match(/\d+(?:\.\d+)+/)?.[0]
      if (!compatible) throw new Error('OptiFine 官方未标记此构建兼容 Forge')
      if (
        !s.build.startsWith('local:') &&
        (s.build.split('.')[0] !== compatible.split('.')[0] ||
          s.build.localeCompare(compatible, 'en', { numeric: true }) < 0)
      )
        throw new Error('该 OptiFine 构建要求 Forge ' + compatible)
    }
    paths.push({
      kind: 'optifine',
      path: await resolveOptiFine(s.game, s.optifine, stage, signal, localFile(root, s.optifine))
    })
  }
  if (s.optifabric) {
    const chosen = localFile(root, s.optifabric)
    let path: string
    if (chosen) {
      path = join(stage, basename(chosen))
      await copyFile(chosen, path)
    } else {
      const options = await optifabricVersions(s.game)
      if (!options.some((o) => o.id === s.optifabric))
        throw new Error('OptiFabric 与 Minecraft 版本不匹配')
      const f = await cfFile(322385, Number(s.optifabric.split(':')[2]))
      path = join(stage, safeId(f.name))
      await obtain({ path, download: { url: f.url, size: f.size, sha1: f.hashes.sha1 } }, signal)
    }
    const archive = await ZipArchive.open(path, 128 * 1024 ** 2)
    try {
      const entry = archive.entries.find((e) => e.name === 'fabric.mod.json')
      if (!entry) throw new Error('未发现 Fabric 模组描述')
      const meta = JSON.parse(await archive.readText(entry, 1024 ** 2, signal))
      if (meta.id !== 'optifabric') throw new Error('所选文件不是 OptiFabric')
      if (chosen && meta.depends?.minecraft && !matchMinecraft(s.game, meta.depends.minecraft))
        throw new Error('本地 OptiFabric 未声明支持 Minecraft ' + s.game)
    } finally {
      await archive.close()
    }
    paths.push({ kind: 'optifabric', path })
  }
  return Promise.all(
    paths.map(async ({ kind, path }) => ({
      kind,
      name: basename(path),
      sha1: await hashFile(path)
    }))
  )
}
function matchMinecraft(game: string, requirements: string | string[]): boolean {
  return [requirements].flat().some((rule) =>
    rule.split(/\s*\|\|\s*/).some((clause) =>
      clause
        .trim()
        .split(/\s+/)
        .every((token) => {
          if (token === '*') return true
          const m = /^(>=|<=|>|<|=|~|\^)?([\w.-]+)$/.exec(token)
          if (!m) return false
          const [, op, value] = m
          if (/[x*]$/i.test(value)) return game.startsWith(value.slice(0, -1))
          const diff = game.localeCompare(value, 'en', { numeric: true })
          switch (op) {
            case '>=':
              return diff >= 0
            case '<=':
              return diff <= 0
            case '>':
              return diff > 0
            case '<':
              return diff < 0
            case '~':
              return (
                diff >= 0 &&
                game.split('.').slice(0, 2).join('.') === value.split('.').slice(0, 2).join('.')
              )
            case '^':
              return diff >= 0 && game.split('.')[0] === value.split('.')[0]
            default:
              return diff === 0
          }
        })
    )
  )
}
async function publishMods(
  staging: string,
  mods: string,
  previous: ManagedFile[],
  next: ManagedFile[],
  publish: () => Promise<void>,
  signal: AbortSignal
): Promise<void> {
  const backups: { old: string; temp: string }[] = [],
    linked: string[] = []
  try {
    if (previous.length || next.length) {
      await mkdir(mods, { recursive: true })
      if (!(await lstat(mods)).isDirectory()) throw new Error('模组目录需要是普通目录。')
    }
    const disabled = new Set<string>()
    for (const item of previous) {
      for (const suffix of ['', '.disabled']) {
        const old = join(mods, safeId(item.name) + suffix),
          info = await lstat(old).catch((error) => {
            if (error.code === 'ENOENT') return null
            throw error
          })
        if (!info) continue
        if (!info.isFile() || (await hashFile(old)) !== item.sha1)
          throw new Error('已管理的组件被外部修改，请先备份处理：' + item.name)
        const temp = join(staging, 'backup-' + randomUUID())
        await rename(old, temp)
        backups.push({ old, temp })
        if (suffix) disabled.add(item.kind ?? item.name)
      }
    }
    for (const item of next) {
      const dest = join(mods, item.name + (disabled.has(item.kind ?? item.name) ? '.disabled' : ''))
      await link(join(staging, item.name), dest).catch((error) => {
        if (error.code === 'EEXIST')
          throw new Error('已有同名模组，请先检查：' + item.name, { cause: error })
        throw error
      })
      linked.push(dest)
    }
    signal.throwIfAborted()
    await publish()
  } catch (error) {
    for (const dest of linked) await rm(dest, { force: true })
    for (const b of backups) await rename(b.temp, b.old)
    throw error
  }
}

async function apply(ctx: ComponentsContext, s: ComponentSelection): Promise<void> {
  validChoice(s)
  const state = ctx.state(),
    root = state.settings.gameDir
  if (s.editing && !state.versions.some((v) => v.id === s.editing))
    throw new Error('未找到待修改实例')
  const editDir = s.editing ? ctx.workDir() : undefined
  if (s.editing && state.selected !== s.editing) throw new Error('当前实例已切换，请重新打开')
  const named = s.editing ?? s.name.trim(),
    javaPath = state.settings.javaPath || undefined
  const assertEditable = (): void => {
    const targets = [s.game, named, s.editing].filter((id): id is string => !!id)
    if (targets.some((id) => versionActive(root, id)))
      throw new Error('请先退出目标游戏实例，再修改组件。')
  }
  assertEditable()
  await ctx.runTask('配置组件 · ' + (named || s.game), async (progress, signal) => {
    assertEditable()
    if (ctx.state().settings.gameDir !== root) throw new Error('游戏目录已改变，请重新开始任务。')
    if (s.editing && (await componentSetup(root, s.editing)).game !== s.game)
      throw new Error('不能通过修改组件更换原版游戏版本')
    const previous = s.editing ? await readRecord(root, s.editing) : undefined
    if (!s.editing && named && (await lstat(join(root, 'versions', named)).catch(() => null)))
      throw new Error('已有同名实例，请修改名称或在实例管理中修改组件。')
    const privateDir = join(root, '.fangjing-installers')
    await mkdir(privateDir, { recursive: true })
    const stage = await mkdtemp(join(privateDir, 'apply-'))
    try {
      for (const token of [s.build, s.fabricApi, s.optifine, s.optifabric, s.liteAddon]) {
        const jar = localFile(root, token)
        if (jar && (await hashFile(jar)) !== token!.split(':')[1])
          throw new Error('本地组件缓存已改变，请重新选择 JAR')
      }
      const next = await addMods(root, s, stage, signal)
      let source = s.game
      if (s.loader === 'forge' || s.loader === 'neoforge')
        source = await installForgeLoader(
          root,
          s.game,
          s.loader,
          s.build,
          progress,
          signal,
          javaPath,
          localFile(root, s.build)
        )
      else if (s.loader === 'liteloader') {
        const lite = await installLiteLoader(
          root,
          s.game,
          s.build,
          progress,
          signal,
          localFile(root, s.build)
        )
        if (s.optifine) {
          const parent = await installOptiFineProfile(
            root,
            s.game,
            s.optifine,
            progress,
            signal,
            javaPath,
            localFile(root, s.optifine)
          )
          source = await combineLiteLoader(root, parent, lite, signal)
        } else source = lite
      } else if (s.loader === 'fabric')
        source = await installFabric(root, s.game, progress, signal, s.build)
      else if (s.loader === 'quilt')
        source = await installQuilt(root, s.game, progress, signal, s.build)
      else if (s.optifine)
        source = await installOptiFineProfile(
          root,
          s.game,
          s.optifine,
          progress,
          signal,
          javaPath,
          localFile(root, s.optifine)
        )
      else await installVersion(root, s.game, progress, signal)
      if (s.liteAddon) {
        const lite = await installLiteLoader(
          root,
          s.game,
          s.liteAddon,
          progress,
          signal,
          localFile(root, s.liteAddon)
        )
        source = await combineLiteLoader(root, source, lite, signal)
      }
      const id = named || (next.length ? source + '-mods' : source)
      const folder = join(root, 'versions', safeId(id))
      const isolated = s.editing ? editDir === folder : !!(next.length || named)
      const work = editDir || (isolated ? folder : root)
      const existing = await lstat(folder).catch(() => null)
      if (existing && !existing.isDirectory()) throw new Error('版本目录不是普通目录')
      if (!s.editing && !named && next.length && existing)
        throw new Error('已有同名组件实例，请指定新名称或修改现有实例。')
      assertEditable()
      if (versionActive(root, id)) throw new Error('请退出该游戏实例后重试。')
      if (
        work === root &&
        (previous?.mods.length || next.length) &&
        ctx
          .state()
          .versions.some(
            (v) => versionActive(root, v.id) && !(v.isolated ?? ctx.state().settings.isolated)
          )
      )
        throw new Error('有游戏正在使用共享模组目录，请先退出游戏。')
      if (!s.editing && id === source && !next.length) return id
      const record: RecordFile = {
        selection: { ...s, name: id, editing: undefined },
        source,
        isolated,
        mods: next
      }
      const recordTemp = join(stage, 'record.json')
      await writeFile(recordTemp, JSON.stringify(record), { flag: 'wx', signal })
      if (!existing) {
        const instance = join(stage, 'instance')
        await mkdir(instance)
        const profile: Partial<Version> = { id, inheritsFrom: source, fangjingIsolated: isolated }
        await writeFile(join(instance, id + '.json'), JSON.stringify(profile), { signal })
        await rename(recordTemp, join(instance, recordName))
        if (next.length) {
          await mkdir(join(instance, 'mods'))
          for (const item of next)
            await rename(join(stage, item.name), join(instance, 'mods', item.name))
        }
        signal.throwIfAborted()
        await rename(instance, folder)
      } else {
        if (previous?.mods.length && previous.isolated !== isolated)
          throw new Error('组件安装目录已改变，请恢复上次使用的版本隔离设置再修改。')
        await publishMods(
          stage,
          join(work, 'mods'),
          previous?.mods ?? [],
          next,
          () => rename(recordTemp, join(folder, recordName)),
          signal
        )
      }
      return id
    } finally {
      await rm(stage, { recursive: true, force: true })
    }
  })
}

export function registerComponents(ctx: ComponentsContext): void {
  const on = <A extends unknown[], R>(channel: string, handler: (...args: A) => R): void => {
    ipcMain.handle('components:' + channel, (event, ...args) => {
      const win = ctx.window()
      if (
        !win ||
        win.isDestroyed() ||
        event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame
      )
        throw new Error('无效的窗口请求。')
      return handler(...(args as A))
    })
  }
  on('versions', (game: string, kind: ComponentKind) =>
    kind === 'optifabric' ? optifabricVersions(safeId(game)) : listComponents(game, kind)
  )
  on('setup', (id: string) => componentSetup(ctx.state().settings.gameDir, id))
  on('file', (kind: ComponentKind, game: string) => pickLocal(ctx, kind, game))
  on('apply', (s: ComponentSelection) => apply(ctx, s))
  on('changes', (game: string) => gameChangelog(safeId(game)))
  on('wiki', (game: string) => {
    const url = new URL('https://zh.minecraft.wiki/w/Special:Search')
    url.searchParams.set('search', 'Java版 ' + safeId(game))
    url.searchParams.set('go', '前往')
    return shell.openExternal(url.href)
  })
  on('jar', async (game: string, kind: 'server' | 'client') => {
    if (!['server', 'client'].includes(kind)) throw new Error('文件类型无效')
    const version = await officialVersion(game),
      file = version.downloads[kind],
      win = ctx.window()
    if (!file?.sha1 || !win) throw new Error('Minecraft ' + game + ' 没有该独立文件')
    const selected = await dialog.showSaveDialog(win, {
      defaultPath: 'minecraft-' + kind + '-' + safeId(game) + '.jar',
      filters: [{ name: 'Java 归档', extensions: ['jar'] }]
    })
    if (selected.canceled || !selected.filePath) return null
    const path = selected.filePath
    await (ctx.runTransfer ?? ctx.runTask)(
      '下载 ' + game + ' ' + (kind === 'server' ? '服务端' : '客户端'),
      async (progress, signal) => {
        progress({ stage: '下载并校验 JAR', completed: 0, total: 1 })
        await obtain({ path, download: file }, signal)
      }
    )
    return path
  })
}
