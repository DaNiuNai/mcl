import { app, dialog, nativeImage, shell } from 'electron'
import type { BrowserWindow } from 'electron'
import { existsSync } from 'node:fs'
import { chmod, lstat, mkdir, readFile, readdir, rename, writeFile, rm } from 'node:fs/promises'
import { basename, join, parse, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { safeId } from './game-metadata'
import { versionActive } from './game'
import { serverAddress } from './multiplayer'
import {
  globalLaunch,
  instanceEntry,
  isolationPolicy,
  moveEntry,
  registeredRoots,
  setRoots,
  updateEntry,
  updateLaunch
} from './instances-config'
import type { GameVersion, LauncherState } from '../shared/launcher'
import type {
  InstanceCategory,
  InstanceFolder,
  IsolationPolicy,
  LaunchFormData,
  LaunchOverrides,
  RootEntry
} from '../shared/instances'

export { initializeInstances } from './instances-config'
interface Context {
  on: <A extends unknown[], R>(channel: string, fn: (...args: A) => R) => void
  state: LauncherState
  getWindow: () => BrowserWindow | null
  dataDir: string
  refresh: () => Promise<void>
  selectRoot: (path: string) => Promise<void>
  isBusy: () => boolean
  authorizeJava: (path: string) => boolean
}
export function parseLaunchRequest(
  argv: string[],
  currentRoot: string
): { root: string; id: string } | undefined {
  const flag = argv.find((arg) => arg.startsWith('--mcl-launch='))
  if (!flag) return
  const { root, id } = JSON.parse(Buffer.from(flag.slice(13), 'base64url').toString('utf8'))
  if (!registeredRoots(currentRoot).some((d) => d.path === root))
    throw new Error('启动脚本指定的目录已从启动器移除')
  return { root, id: safeId(id) }
}
const quote = (value: string): string => "'" + value.replaceAll("'", "'\\''") + "'"
function scriptText(root: string, id: string): string {
  const target = '--mcl-launch=' + Buffer.from(JSON.stringify({ root, id })).toString('base64url')
  const args = [process.execPath, ...(process.defaultApp ? [app.getAppPath()] : []), target]
  if (process.platform === 'win32')
    return (
      '@echo off\r\nsetlocal DisableDelayedExpansion\r\n' +
      args.map((s) => '"' + s.replaceAll('%', '%%') + '"').join(' ') +
      '\r\n'
    )
  return '#!/bin/sh\nexec ' + args.map(quote).join(' ') + '\n'
}
interface DependencyFile {
  id: string
  path: string
  raw: string
  data: { inheritsFrom?: string; jar?: string; source?: string }
}
async function dependentFiles(root: string, id: string): Promise<DependencyFile[]> {
  const result: DependencyFile[] = []
  for (const dir of await readdir(join(root, 'versions'), { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name === id) continue
    for (const file of [dir.name + '.json', '.fangjing-components.json']) {
      const path = join(root, 'versions', dir.name, file)
      const fileInfo = await lstat(path).catch((e) => {
        if (e.code === 'ENOENT') return null
        throw e
      })
      if (!fileInfo?.isFile()) continue
      const raw = await readFile(path, 'utf8')
      let data
      try {
        data = JSON.parse(raw)
      } catch {
        continue
      }
      if (
        data &&
        (data.inheritsFrom === id ||
          data.jar === id ||
          (file.startsWith('.') && data.source === id))
      )
        result.push({ id: dir.name, path, raw, data })
    }
  }
  return result
}
async function replaceText(path: string, content: string): Promise<void> {
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temp, content, { flag: 'wx' })
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}
async function renameVersion(root: string, id: string, name: string): Promise<void> {
  const folder = join(root, 'versions', id),
    dest = join(root, 'versions', name)
  if (
    name.startsWith('.') ||
    name.length > 160 ||
    /^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  )
    throw new Error('请输入有效的实例名称。')
  const source = await lstat(folder)
  const existing = await lstat(dest).catch((e) => {
    if (e.code === 'ENOENT') return null
    throw e
  })
  if (existing && (existing.ino !== source.ino || existing.dev !== source.dev))
    throw new Error('已有同名实例。')
  const refs = await dependentFiles(root, id)
  if (refs.some((ref) => versionActive(root, ref.id)))
    throw new Error('依赖此版本的实例正在运行，请退出游戏后重试。')
  const undo: (() => Promise<unknown>)[] = []
  try {
    await rename(folder, dest)
    undo.push(() => rename(dest, folder))
    for (const ext of ['.json', '.jar']) {
      const prev = join(dest, id + ext),
        next = join(dest, name + ext)
      if (!existsSync(prev)) continue
      if (existsSync(next) && !existing) throw new Error('目标文件已存在：' + basename(next))
      await rename(prev, next)
      undo.push(() => rename(next, prev))
      if (ext === '.json') {
        const before = await readFile(next, 'utf8')
        let data
        try {
          data = JSON.parse(before)
        } catch {
          continue
        }
        if (!data || typeof data !== 'object') continue
        data.id = name
        if (data.jar === id) data.jar = name
        await replaceText(next, JSON.stringify(data, null, 2))
        undo.push(() => replaceText(next, before))
      }
    }
    for (const ref of refs) {
      for (const prop of ['inheritsFrom', 'jar', 'source'] as const) {
        if (ref.data[prop] === id) ref.data[prop] = name
      }
      await replaceText(ref.path, JSON.stringify(ref.data, null, 2))
      undo.push(() => replaceText(ref.path, ref.raw))
    }
    moveEntry(root, id, name)
  } catch (e) {
    for (const restore of undo.reverse()) await restore()
    throw e
  }
}
function checkedSettings(
  values: LaunchOverrides,
  trustedJava: (s: string) => boolean,
  previous: LaunchOverrides
): LaunchOverrides {
  if (!values || typeof values !== 'object' || Array.isArray(values))
    throw new Error('无效的启动设置。')
  const clean: Record<string, unknown> = {}
  const enums: Record<string, string[]> = {
    memoryMode: ['fixed', 'auto'],
    windowMode: ['default', 'custom', 'fullscreen', 'launcher'],
    behavior: ['keep', 'hide', 'minimize', 'quit'],
    priority: ['normal', 'low', 'high'],
    gc: ['default', 'g1', 'zgc'],
    loginMode: ['any', 'microsoft', 'offline', 'nide', 'authlib']
  }
  const ranges: Record<string, [number, number]> = {
    width: [320, 16384],
    height: [200, 16384],
    javaMajor: [1, 100],
    memoryMb: [512, 16384]
  }
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) continue
    if (k in enums && enums[k].includes(v)) clean[k] = v
    else if (k in ranges && Number.isInteger(v) && v >= ranges[k][0] && v <= ranges[k][1])
      clean[k] = v
    else if (['waitCommand', 'isolated'].includes(k) && typeof v === 'boolean') clean[k] = v
    else if (
      ['beforeCommand', 'jvmArgs', 'gameArgs', 'server', 'authServer', 'javaPath'].includes(k) &&
      typeof v === 'string' &&
      v.length <= 8192 &&
      !v.includes('\0')
    )
      clean[k] = v.trim()
    else throw new Error('启动设置无效：' + k)
  }
  const out = clean as LaunchOverrides
  if (out.javaPath && out.javaPath !== previous.javaPath && !trustedJava(out.javaPath))
    throw new Error('请使用文件选择器指定 Java。')
  if (out.server) out.server = serverAddress(out.server)
  return out
}
export function registerInstances(ctx: Context): void {
  const { on, state } = ctx
  const roots = (): RootEntry[] => registeredRoots(state.settings.gameDir)
  const window = (): BrowserWindow => {
    const w = ctx.getWindow()
    if (!w) throw new Error('窗口已关闭')
    return w
  }
  const requireIdle = (): void => {
    if (ctx.isBusy()) throw new Error('请等待当前启动或安装任务结束。')
  }
  const ensureRoot = (root: string): void => {
    if (!roots().some((d) => d.path === root)) throw new Error('游戏目录已被移除。')
  }
  const entry = (root: string, id: string): GameVersion => {
    if (root !== state.settings.gameDir) throw new Error('游戏目录已切换，请重试。')
    safeId(id)
    const item = state.versions.find((v) => v.id === id)
    if (!item) throw new Error('实例已被移除。')
    return item
  }
  let mutating = false
  async function mutate(fn: () => Promise<void>): Promise<void> {
    if (mutating) throw new Error('另一项实例操作正在执行。')
    mutating = true
    try {
      await fn()
    } finally {
      mutating = false
    }
  }
  on('instance:roots', roots)
  on('instance:add-root', () =>
    mutate(async () => {
      requireIdle()
      const result = await dialog.showOpenDialog(window(), {
        title: '添加 Minecraft 游戏目录',
        properties: ['openDirectory', 'createDirectory']
      })
      if (result.canceled || !result.filePaths[0]) return
      const path = resolve(result.filePaths[0])
      const all = roots()
      if (!all.some((d) => d.path === path)) all.push({ path, name: basename(path) || path })
      requireIdle()
      await ctx.selectRoot(path)
      setRoots(all)
    })
  )
  on('instance:use-root', (path: string) =>
    mutate(async () => {
      requireIdle()
      ensureRoot(path)
      const all = roots()
      await ctx.selectRoot(path)
      setRoots(all)
    })
  )
  on('instance:rename-root', (path: string, name: string) =>
    mutate(async () => {
      ensureRoot(path)
      if (!name.trim() || name.length > 120) throw new Error('请输入 1～120 字的目录名称。')
      setRoots(roots().map((d) => (d.path === path ? { path, name: name.trim() } : d)))
    })
  )
  async function removeRoot(path: string, trash: boolean): Promise<void> {
    requireIdle()
    ensureRoot(path)
    const rest = roots().filter((d) => d.path !== path)
    if (!rest.length) throw new Error('请先添加另一个游戏目录，再移除最后一个目录。')
    if (trash) {
      if (
        versionActive(path) ||
        [parse(path).root, homedir(), resolve(ctx.dataDir)].includes(resolve(path)) ||
        !(await lstat(join(path, 'versions')).catch(() => null))?.isDirectory()
      )
        throw new Error('此目录正在使用，或不是可移入回收站的游戏目录。')
      const confirm = await dialog.showMessageBox(window(), {
        type: 'warning',
        message: '将整个游戏目录移入回收站？',
        detail: path + '\n其中的所有版本、存档及其他文件都会一起移入回收站。',
        buttons: ['取消', '移入回收站'],
        defaultId: 0,
        cancelId: 0
      })
      if (confirm.response !== 1) return
    }
    requireIdle()
    const active = state.settings.gameDir === path
    if (active) await ctx.selectRoot(rest[0].path)
    try {
      if (trash) await shell.trashItem(path)
      setRoots(rest)
    } catch (e) {
      if (active) await ctx.selectRoot(path)
      throw e
    }
  }
  on('instance:forget-root', (path: string) => mutate(() => removeRoot(path, false)))
  on('instance:trash-root', (path: string) => mutate(() => removeRoot(path, true)))
  on(
    'instance:edit',
    (
      root: string,
      id: string,
      patch: { description?: string; favorite?: boolean; category?: InstanceCategory }
    ) =>
      mutate(async () => {
        entry(root, id)
        const old = { ...instanceEntry(root, id) }
        if (patch.description !== undefined) {
          if (typeof patch.description !== 'string' || patch.description.length > 500)
            throw new Error('描述最多 500 字')
          old.description = patch.description
        }
        if (patch.category !== undefined) {
          if (!['auto', 'normal', 'modded', 'rare', 'hidden'].includes(patch.category))
            throw new Error('未知分类')
          old.category = patch.category
        }
        if (typeof patch.favorite === 'boolean') old.favorite = patch.favorite
        updateEntry(root, id, old)
        await ctx.refresh()
      })
  )
  on('instance:icon', (root: string, id: string, reset = false) =>
    mutate(async () => {
      entry(root, id)
      let icon = ''
      if (!reset) {
        const pick = await dialog.showOpenDialog(window(), {
          title: '选择实例图标',
          properties: ['openFile'],
          filters: [{ name: '图像', extensions: ['png', 'jpg', 'jpeg'] }]
        })
        if (pick.canceled || !pick.filePaths[0]) return
        const path = pick.filePaths[0]
        if ((await lstat(path)).size > 8 * 1024 * 1024) throw new Error('图标大小应小于 8 MB。')
        const image = nativeImage.createFromPath(path)
        if (image.isEmpty()) throw new Error('无法读取图像。')
        icon = image.resize({ width: 64, height: 64 }).toDataURL()
      }
      entry(root, id)
      updateEntry(root, id, { ...instanceEntry(root, id), icon })
      await ctx.refresh()
    })
  )
  on('instance:rename', (root: string, id: string, name: string) =>
    mutate(async () => {
      requireIdle()
      entry(root, id)
      if (versionActive(root, id)) throw new Error('请先退出此游戏实例。')
      const newId = safeId(name.trim())
      if (newId === id) return
      await renameVersion(root, id, newId)
      if (state.settings.gameDir === root && state.selected === id) state.selected = newId
      await ctx.refresh()
    })
  )
  on('instance:trash', (root: string, id: string) =>
    mutate(async () => {
      requireIdle()
      entry(root, id)
      const confirm = await dialog.showMessageBox(window(), {
        type: 'warning',
        message: '将实例移入回收站？',
        detail: join(root, 'versions', id) + '\n该目录下的独立存档、模组和设置也会一起移入回收站。',
        buttons: ['取消', '移入回收站'],
        defaultId: 0,
        cancelId: 0
      })
      if (confirm.response !== 1) return
      requireIdle()
      entry(root, id)
      if (versionActive(root, id)) throw new Error('请先退出此游戏实例。')
      const refs = [...new Set((await dependentFiles(root, id)).map((ref) => ref.id))]
      if (refs.length) throw new Error('其他实例仍依赖该版本：' + refs.join('、'))
      await shell.trashItem(join(root, 'versions', id))
      moveEntry(root, id)
      await ctx.refresh()
    })
  )
  on('instance:open', async (root: string, id: string, kind: InstanceFolder) => {
    const v = entry(root, id)
    if (
      !['version', 'saves', 'mods', 'screenshots', 'resourcepacks', 'shaderpacks', 'logs'].includes(
        kind
      )
    )
      throw new Error('未知的目录类型。')
    const base = join(root, 'versions', id)
    const dir =
      kind === 'version' ? base : join((v.isolated ?? state.settings.isolated) ? base : root, kind)
    await mkdir(dir, { recursive: true })
    const err = await shell.openPath(dir)
    if (err) throw new Error(err)
  })
  on('instance:script', async (root: string, id: string) => {
    entry(root, id)
    const win = process.platform === 'win32'
    const result = await dialog.showSaveDialog(window(), {
      title: '导出启动脚本',
      defaultPath: id + (win ? '.cmd' : '.sh'),
      filters: [{ name: '启动脚本', extensions: [win ? 'cmd' : 'sh'] }]
    })
    if (!result.filePath || result.canceled) return
    await writeFile(result.filePath, scriptText(root, id), { mode: 0o700 })
    if (!win) await chmod(result.filePath, 0o700)
  })
  on('instance:get-launch', (root: string, id: string): LaunchFormData => {
    if (root !== state.settings.gameDir) throw new Error('游戏目录已切换。')
    if (id) entry(root, id)
    return {
      root,
      id,
      values: id ? instanceEntry(root, id).launch || {} : globalLaunch(),
      inherited: {
        isolated: id
          ? (state.versions.find((v) => v.id === id)?.isolated ?? state.settings.isolated)
          : state.settings.isolated,
        javaPath: state.settings.javaPath,
        memoryMb: state.settings.memoryMb,
        ...(id ? globalLaunch() : {})
      },
      isolationPolicy: isolationPolicy()
    }
  })
  on(
    'instance:save-launch',
    (root: string, id: string, values: LaunchOverrides, policy: IsolationPolicy) =>
      mutate(async () => {
        if (root !== state.settings.gameDir) throw new Error('游戏目录已切换。')
        if (id) entry(root, id)
        if (!['global', 'none', 'modded', 'preview', 'modded-preview', 'all'].includes(policy))
          throw new Error('无效的隔离策略。')
        const prior = id ? instanceEntry(root, id).launch || {} : globalLaunch()
        const next = checkedSettings(values, ctx.authorizeJava, prior)
        const effective = { ...(id ? globalLaunch() : {}), ...next }
        if (
          effective.loginMode === 'authlib' &&
          (!effective.authServer || !/^https:\/\/[^\s]+$/i.test(effective.authServer))
        )
          throw new Error('请输入 HTTPS 认证服务器地址。')
        if (effective.loginMode === 'nide' && !/^[\da-f]{32}$/i.test(effective.authServer || ''))
          throw new Error('统一通行证服务器 ID 应为 32 位十六进制。')
        updateLaunch(root, id, next, policy)
        await ctx.refresh()
      })
  )
}
