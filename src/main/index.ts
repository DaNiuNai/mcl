import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { copyFile, mkdir, readdir, rename } from 'node:fs/promises'
import { constants } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { cancelAuth, gameAccount, logout, restoreAccount, signIn } from './auth'
import {
  detectJava,
  installFabric,
  installVersion,
  launchGame,
  listCatalog,
  scanVersions
} from './game'
import { getGameLog, getLogDirectory } from './game-logs'
import { installQuilt } from './loaders'
import { installModpack } from './modpack'
import { installJava, type InstallProgress } from './game'
import { registerCatalogIpc } from './catalog'
import icon from '../../resources/icon.png?asset'
import { discoverLan, serverAddress } from './multiplayer'
import type { InstallTask, LauncherState, Settings } from '../shared/launcher'

if (is.dev && process.env.MCL_USER_DATA) app.setPath('userData', resolve(process.env.MCL_USER_DATA))
const dataDir = app.getPath('userData')
const configFile = join(dataDir, 'launcher.json')
const defaultSettings: Settings = {
  gameDir: join(dataDir, 'minecraft'),
  javaPath: '',
  memoryMb: 2048,
  accent: '#416de2',
  isolated: false
}
const state: LauncherState = {
  settings: defaultSettings,
  versions: [],
  selected: '',
  username: 'Player',
  microsoft: null,
  savedMicrosoft: null,
  clientId: process.env.MCL_MICROSOFT_CLIENT_ID || '',
  java: null,
  servers: [],
  tasks: [],
  logs: [],
  launches: 0
}
let previouslyLicensed = false
let activeDownload: AbortController | undefined
let launching = false
let win: BrowserWindow | null = null

function persist(): void {
  const { settings, selected, username, clientId, servers, tasks, logs, launches } = state
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(
    configFile + '.new',
    JSON.stringify({
      settings,
      selected,
      username,
      clientId,
      servers,
      tasks,
      logs,
      launches,
      previouslyLicensed,
      activeAccount: state.microsoft ? 'microsoft' : 'local'
    }),
    { mode: 0o600 }
  )
  renameSync(configFile + '.new', configFile)
}
function log(message: string): void {
  state.logs.unshift(`[${new Date().toLocaleString('zh-CN', { hour12: false })}] ${message}`)
  state.logs.length = Math.min(state.logs.length, 120)
}
function broadcast(): void {
  if (win && !win.isDestroyed()) win.webContents.send('launcher:state', state)
}
async function scan(): Promise<void> {
  const dir = state.settings.gameDir
  const versions = await scanVersions(dir)
  if (state.settings.gameDir !== dir) return
  state.versions = versions
  if (!versions.some((v) => v.id === state.selected)) state.selected = versions[0]?.id ?? ''
}
async function checkJava(): Promise<typeof state.java> {
  const path = state.settings.javaPath
  const dir = state.settings.gameDir
  const selected = state.selected
  const java = await detectJava(
    path || undefined,
    dir,
    state.versions.find((v) => v.id === selected)?.javaMajor,
    selected || undefined
  )
  if (
    state.settings.javaPath === path &&
    state.settings.gameDir === dir &&
    state.selected === selected
  ) {
    state.java = java
    broadcast()
  }
  return java
}
async function initialize(): Promise<void> {
  let localSelected = false
  if (existsSync(configFile)) {
    let saved
    try {
      saved = JSON.parse(readFileSync(configFile, 'utf8'))
    } catch {
      throw new Error('启动器配置损坏：' + configFile)
    }
    Object.assign(state, {
      settings: { ...defaultSettings, ...saved.settings },
      username: saved.username || 'Player',
      selected: saved.selected || '',
      clientId: saved.clientId || state.clientId,
      servers: saved.servers || [],
      tasks: (saved.tasks || []).map((task: InstallTask) =>
        task.status === 'running' ? { ...task, status: 'cancelled', stage: '上次退出时中断' } : task
      ),
      logs: saved.logs || [],
      launches: saved.launches || 0
    })
    previouslyLicensed = Boolean(saved.previouslyLicensed)
    localSelected = saved.activeAccount === 'local'
  }
  state.savedMicrosoft = await restoreAccount()
  state.microsoft = localSelected ? null : state.savedMicrosoft
  await scan().catch((error) => log(String(error)))
  log('启动器已就绪')
  persist()
}
const purchaseUrl = 'https://www.minecraft.net/zh-hans/store/minecraft-java-bedrock-edition-pc'
const sponsorUrl = 'https://meloong.com/afd/a/LTCat'
async function openExternal(value: string): Promise<void> {
  const url = new URL(value)
  if (
    ![
      purchaseUrl,
      sponsorUrl,
      'https://github.com/Meloong-Git/PCL',
      'https://www.microsoft.com/link',
      'https://microsoft.com/devicelogin',
      'https://www.microsoft.com/devicelogin',
      'https://aka.ms/devicelogin',
      'https://files.minecraftforge.net',
      'https://neoforged.net'
    ].includes(url.href.replace(/\/$/, ''))
  )
    throw new Error('无法打开此外部地址。')
  await shell.openExternal(url.href)
}
const knownDirs = new Set<string>()
const knownJava = new Set<string>()
async function pickPath(kind: 'java' | 'dir'): Promise<string | null> {
  const result = await dialog.showOpenDialog(win!, {
    title: kind === 'dir' ? '选择 Minecraft 游戏目录' : '选择 Java 可执行文件',
    properties: kind === 'dir' ? ['openDirectory', 'createDirectory'] : ['openFile']
  })
  const path = result.filePaths[0]
  if (result.canceled || !path) return null
  if (kind === 'java' && !/^javaw?(\.exe)?$/i.test(basename(path)))
    throw new Error('请选择 Java 安装目录中 bin 下的 java 或 javaw。')
  ;(kind === 'dir' ? knownDirs : knownJava).add(path)
  return path
}
async function settings(patch: Partial<Settings>): Promise<void> {
  const previous = state.settings
  const next = { ...previous }
  if (patch.gameDir !== undefined && patch.gameDir !== previous.gameDir) {
    if (activeDownload || launching) throw new Error('请在当前任务结束后切换游戏目录。')
    if (!isAbsolute(patch.gameDir) || !knownDirs.has(patch.gameDir))
      throw new Error('请使用目录选择器选择游戏目录。')
    next.gameDir = patch.gameDir
  }
  if (patch.javaPath !== undefined && patch.javaPath !== previous.javaPath) {
    if (patch.javaPath && !knownJava.has(patch.javaPath))
      throw new Error('请通过文件选择器选择 Java。')
    next.javaPath = patch.javaPath
  }
  if (patch.memoryMb !== undefined) {
    if (!Number.isInteger(patch.memoryMb) || patch.memoryMb < 512 || patch.memoryMb > 16384)
      throw new Error('无效的内存设置。')
    next.memoryMb = patch.memoryMb
  }
  if (patch.accent && /^#[0-9a-f]{6}$/i.test(patch.accent)) next.accent = patch.accent
  if (typeof patch.isolated === 'boolean') next.isolated = patch.isolated
  if (next.gameDir !== previous.gameDir) {
    const versions = await scanVersions(next.gameDir)
    if (activeDownload || launching || state.settings !== previous)
      throw new Error('启动器状态已更新，请重试目录切换。')
    state.versions = versions
    state.selected = versions[0]?.id || ''
  }
  state.settings = next
  persist()
  broadcast()
  if (next.javaPath !== previous.javaPath || next.gameDir !== previous.gameDir) await checkJava()
}
type Progress = (progress: InstallProgress) => void
async function runTask(
  label: string,
  work: (progress: Progress, signal: AbortSignal) => Promise<string | void>,
  loader?: InstallTask['loader']
): Promise<void> {
  if (activeDownload || launching) throw new Error('已有任务正在运行，请稍后重试。')
  const controller = new AbortController()
  activeDownload = controller
  const task: InstallTask = {
    version: label,
    loader,
    status: 'running',
    stage: '正在准备',
    completed: 0,
    total: 0,
    time: new Date().toISOString()
  }
  state.tasks = [task, ...state.tasks].slice(0, 30)
  log('开始安装 · ' + label)
  try {
    persist()
    broadcast()
    let last = 0
    const progress: Progress = (p) => {
      Object.assign(task, p)
      if (Date.now() - last > 120) {
        broadcast()
        last = Date.now()
      }
    }
    const id = await work(progress, controller.signal)
    if (id) {
      await scan()
      state.selected = id
    }
    await checkJava()
    Object.assign(task, { status: 'complete', stage: '安装完成', completed: 1, total: 1 })
    log('安装完成 · ' + (id || label))
  } catch (error) {
    task.status = controller.signal.aborted ? 'cancelled' : 'failed'
    task.stage = controller.signal.aborted ? '已取消安装' : message(error)
    log(label + ' · ' + task.stage)
    throw new Error(task.stage, { cause: error })
  } finally {
    activeDownload = undefined
    persist()
    broadcast()
  }
}
async function install(id: string, loader?: InstallTask['loader']): Promise<void> {
  if (
    typeof id !== 'string' ||
    id.length > 150 ||
    (loader !== undefined && loader !== 'fabric' && loader !== 'quilt')
  )
    throw new Error('无效的安装选项。')
  const dir = state.settings.gameDir
  await runTask(
    id,
    async (progress, signal) => {
      if (loader === 'fabric') return installFabric(dir, id, progress, signal)
      if (loader === 'quilt') return installQuilt(dir, id, progress, signal)
      await installVersion(dir, id, progress, signal)
      return id
    },
    loader
  )
}
async function importPack(): Promise<void> {
  const result = await dialog.showOpenDialog(win!, {
    title: '导入 Modrinth 整合包',
    properties: ['openFile'],
    filters: [{ name: 'Modrinth 整合包', extensions: ['mrpack'] }]
  })
  if (result.canceled || !result.filePaths[0]) return
  const path = result.filePaths[0]
  await runTask(basename(path), (progress, signal) =>
    installModpack(state.settings.gameDir, path, progress, signal)
  )
}
function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
const sponsorCounts = new Set([
  10, 20, 40, 60, 80, 100, 120, 150, 200, 250, 300, 350, 400, 500, 600, 700, 800, 900, 1000, 1200,
  1400, 1600, 1800, 2000
])
const purchaseCounts = new Set([
  3, 8, 15, 30, 50, 70, 90, 110, 130, 180, 220, 280, 330, 380, 450, 550, 660, 750, 880, 950, 1100,
  1300, 1500, 1700, 1900
])
async function launch(server?: string): Promise<void> {
  if (launching || activeDownload) throw new Error('请等待当前任务完成。')
  if (!state.versions.some((v) => v.id === state.selected))
    throw new Error('请先安装或选择游戏版本。')
  if (server) server = serverAddress(server)
  launching = true
  const versionId = state.selected
  try {
    const account = state.microsoft ? await gameAccount(true) : null
    const count = state.launches + 1
    if (
      sponsorCounts.has(count) ||
      (!previouslyLicensed && !account && purchaseCounts.has(count))
    ) {
      const sponsor = sponsorCounts.has(count)
      const result = await dialog.showMessageBox(win!, {
        type: 'info',
        message: sponsor ? '支持 PCL 原作者' : '购买 Minecraft Java 版',
        detail: sponsor
          ? '如果你喜欢 PCL，可以赞助原作者龙腾猫跃。'
          : '购买正版可使用微软账户访问在线服务器，并支持游戏开发者。',
        buttons: [sponsor ? '支持原作者' : '前往购买', '继续启动'],
        cancelId: 1
      })
      if (result.response === 0) await openExternal(sponsor ? sponsorUrl : purchaseUrl)
    }
    const result = await launchGame({
      ...state.settings,
      versionId,
      username: account?.username || state.username,
      account: account || undefined,
      server,
      onExit: (code, logPath) => {
        if (code !== 0 && win && !win.isDestroyed())
          win.webContents.send(
            'launcher:gameError',
            `${versionId} 已退出（${code === null ? '信号终止' : '退出码 ' + code}）。可在「更多 → 运行日志」查看游戏输出。`
          )
        log(
          `游戏已退出 · ${versionId} · ${code === null ? '信号终止' : '退出码 ' + code} · ${logPath}`
        )
        persist()
        broadcast()
      }
    })
    state.launches++
    log(`启动 ${versionId} · PID ${result.pid} · ${result.logPath}`)
  } catch (error) {
    log('启动失败 · ' + message(error))
    throw error
  } finally {
    launching = false
    persist()
    broadcast()
  }
}
async function openDirectory(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const error = await shell.openPath(dir)
  if (error) throw new Error(error)
}
function gameWorkDir(): string {
  const selected = state.versions.find((v) => v.id === state.selected)
  return selected && (state.settings.isolated || selected.isolated)
    ? join(state.settings.gameDir, 'versions', selected.id)
    : state.settings.gameDir
}
function modDir(expected = state.selected): string {
  if (expected !== state.selected) throw new Error('当前实例已切换，请重试。')
  if (!state.versions.some((v) => v.id === state.selected))
    throw new Error('请先选择一个本地实例。')
  return join(gameWorkDir(), 'mods')
}

function register(): void {
  const on = <A extends unknown[], R>(channel: string, fn: (...args: A) => R): void => {
    ipcMain.handle('launcher:' + channel, (event, ...args) => {
      if (
        !win ||
        event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame
      )
        throw new Error('无效的窗口请求。')
      return fn(...(args as A))
    })
  }
  on('state', () => state)
  on('refresh', async () => {
    await scan()
    await checkJava()
    persist()
    broadcast()
  })
  on('catalog', () => listCatalog())
  on('install', install)
  on('importPack', importPack)
  on('installJava', async (major: number) => {
    if (!Number.isInteger(major) || major < 8 || major > 100)
      throw new Error('无效的 Java 主版本。')
    await runTask('Java ' + major, async (progress, signal) => {
      const selected = state.selected
      const previous = state.settings.javaPath
      await installJava(state.settings.gameDir, major, progress, signal, selected || undefined)
      if (state.settings.javaPath === previous) state.settings.javaPath = ''
    })
  })
  on('cancel', () => activeDownload?.abort())
  on('select', async (id: string) => {
    if (!state.versions.some((v) => v.id === id)) throw new Error('未找到游戏实例。')
    state.selected = id
    persist()
    broadcast()
    await checkJava()
  })
  on('launch', launch)
  on('settings', settings)
  on('pickDir', () => pickPath('dir'))
  on('pickJava', () => pickPath('java'))
  on('java', checkJava)
  on('gameLog', () => getGameLog(gameWorkDir()))
  on('openLogDir', async () => {
    const dir = await getLogDirectory(gameWorkDir())
    const error = await shell.openPath(dir)
    if (error) throw new Error(error)
  })
  on('openDir', () => openDirectory(state.settings.gameDir))
  on('openExternal', openExternal)
  on('username', (name: string) => {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name))
      throw new Error('角色名需为 3–16 位英文字母、数字或下划线。')
    state.username = name
    state.microsoft = null
    persist()
    broadcast()
  })
  on('useMicrosoft', () => {
    if (!state.savedMicrosoft) throw new Error('请先登录微软账户。')
    state.microsoft = state.savedMicrosoft
    persist()
    broadcast()
  })
  on('login', async (id: string) => {
    state.microsoft = await signIn(id, (p) => win?.webContents.send('launcher:device', p))
    state.savedMicrosoft = state.microsoft
    state.clientId = id
    previouslyLicensed = true
    log('微软账户已登录')
    persist()
    broadcast()
  })
  on('cancelLogin', cancelAuth)
  on('logout', async () => {
    await logout()
    state.savedMicrosoft = null
    state.microsoft = null
    persist()
    broadcast()
  })
  on('addServer', (name: string, raw: string) => {
    const address = serverAddress(raw)
    if (!name.trim() || name.length > 80) throw new Error('请输入 1–80 字的服务器名称。')
    state.servers = [
      ...state.servers.filter((s) => s.address !== address),
      { name: name.trim(), address }
    ]
    persist()
    broadcast()
  })
  on('forgetServer', (address: string) => {
    state.servers = state.servers.filter((s) => s.address !== address)
    persist()
    broadcast()
  })
  on('lan', discoverLan)
  on('mods', async (expected?: string) => {
    try {
      return (await readdir(modDir(expected), { withFileTypes: true }))
        .filter((f) => f.isFile() && /\.jar(?:\.disabled)?$/i.test(f.name))
        .map((f) => f.name)
        .sort()
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw e
    }
  })
  on('addMods', async (expected?: string) => {
    const dir = modDir(expected)
    const result = await dialog.showOpenDialog(win!, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '模组', extensions: ['jar'] }]
    })
    if (result.canceled) return
    if (dir !== modDir(expected)) throw new Error('游戏目录已更改，请重试。')
    await mkdir(dir, { recursive: true })
    for (const path of result.filePaths)
      await copyFile(path, join(dir, basename(path)), constants.COPYFILE_EXCL)
  })
  on('toggleMod', async (name: string, expected?: string) => {
    if (basename(name) !== name || !/\.jar(?:\.disabled)?$/i.test(name))
      throw new Error('无效的模组文件名。')
    const dir = modDir(expected)
    const dest = join(dir, /\.disabled$/i.test(name) ? name.slice(0, -9) : name + '.disabled')
    if (existsSync(dest)) throw new Error('目标文件已存在。')
    await rename(join(dir, name), dest)
  })
  on('window', (action: string) => {
    if (action === 'minimize') win?.minimize()
    if (action === 'maximize') {
      if (win?.isMaximized()) win.unmaximize()
      else win?.maximize()
    }
    if (action === 'close') win?.close()
  })
  registerCatalogIpc(() => win)
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1160,
    height: 780,
    minWidth: 840,
    minHeight: 600,
    show: false,
    title: 'PCL 方境重构版',
    icon,
    frame: process.platform === 'darwin',
    backgroundColor: '#f4f6fa',
    autoHideMenuBar: true,
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 19, y: 17 } }
      : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  const window = win
  const page =
    is.dev && process.env.ELECTRON_RENDERER_URL
      ? process.env.ELECTRON_RENDERER_URL
      : pathToFileURL(join(__dirname, '../renderer/index.html')).href
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== page) event.preventDefault()
  })
  window.on('ready-to-show', () => window.show())
  window.on('closed', () => {
    win = null
    cancelAuth()
  })
  optimizer.watchWindowShortcuts(window)
  void window.loadURL(page)
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app
    .whenReady()
    .then(async () => {
      electronApp.setAppUserModelId('app.fangjing.launcher')
      await initialize()
      register()
      createWindow()
      void checkJava().catch((e) => log(message(e)))
      app.on('activate', () => {
        if (!win) createWindow()
      })
    })
    .catch((e) => {
      dialog.showErrorBox('启动器无法启动', message(e))
      app.quit()
    })
  app.on('before-quit', () => {
    cancelAuth()
    activeDownload?.abort()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
