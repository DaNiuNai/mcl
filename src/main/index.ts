import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeTheme,
  protocol,
  shell
} from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { copyFile, mkdir, readdir, rename } from 'node:fs/promises'
import { constants } from 'node:fs'
import { basename, extname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import {
  cancelAuth,
  cancelSignIn,
  gameAccount,
  logout,
  microsoftAccounts,
  restoreAccount,
  selectMsAccount,
  signIn
} from './accounts/microsoft'
import { detectJava, launchGame } from './game/launch'
import { installFabric, installVersion, listCatalog, type InstallProgress } from './game/install'
import { installJava } from './game/java-runtime'
import { scanVersions } from './game/metadata'
import { getGameLog, getLogDirectory } from './game/logs'
import { installQuilt } from './components/loaders'
import { installModpack, packOptions } from './modpacks/install'
import { customDownload, cleanAssets } from './desktop/toolbox'
import { updateApp, startupUpdates } from './desktop/updater'
import { registerComponents } from './components/manager'
import { registerResources } from './resources/ipc'
import { registerInstances, parseLaunchRequest } from './instances/manager'
import { effectiveLaunch, initializeInstances, rememberRoot } from './instances/config'
import { restoreThird, forgetThird, loginThird, thirdForLaunch } from './accounts/third-party'
import {
  skinStatus,
  changeOffline,
  changeOnline,
  applyOfflineSkin,
  skinAvatar
} from './accounts/skins'
import { TaskQueue } from './downloads/task-queue'
import { setNetwork } from './downloads/network'
import {
  extraHelp,
  openHelpFolder,
  chooseContent,
  storeMediaProtocol,
  exportHomeExample,
  loadHomepage,
  checkPageUrl,
  importContent
} from './desktop/content'
import {
  collectCrash,
  rememberCrash,
  lastCrash,
  importReport,
  exportReport
} from './desktop/diagnostics'
import {
  appearanceDefaults,
  minecraftAssetsUrl,
  networkDefaults,
  type Appearance,
  type NetworkConfig,
  type Report
} from '../shared/desktop'
import { ZipArchive } from './archives/zip-reader'
import icon from '../../resources/icon.png?asset'
import { discoverLan, serverAddress } from './game/multiplayer'
import { defaultAccent } from '../shared/launcher'
import type {
  InstallTask,
  LauncherState,
  MicrosoftLoginProgress,
  Settings
} from '../shared/launcher'

declare const __MCL_BUILD_MICROSOFT_CLIENT_ID__: string

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'mcl-media',
    privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true }
  }
])
if (is.dev && process.env.MCL_USER_DATA) app.setPath('userData', resolve(process.env.MCL_USER_DATA))
const dataDir = app.getPath('userData')
const configFile = join(dataDir, 'launcher.json')
const windowBackground = { dark: '#202020', light: '#b4b4b4' }
const defaultSettings: Settings = {
  gameDir: join(dataDir, 'minecraft'),
  javaPath: '',
  memoryMb: 2048,
  accent: defaultAccent,
  colorMode: 'dark',
  interfaceSounds: true,
  isolated: false
}
const state: LauncherState = {
  settings: defaultSettings,
  appearance: { ...appearanceDefaults },
  network: { ...networkDefaults },
  third: null,
  versions: [],
  selected: '',
  username: 'Player',
  microsoft: null,
  savedMicrosoft: null,
  clientId: process.env.MCL_MICROSOFT_CLIENT_ID?.trim() || __MCL_BUILD_MICROSOFT_CLIENT_ID__,
  java: null,
  servers: [],
  tasks: [],
  logs: [],
  launches: 0
}
let previouslyLicensed = false
let lastDiagnostic: Report | null = null
let activeKind = 'local'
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
      activeAccount: activeKind,
      appearance: state.appearance,
      network: state.network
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
function microsoftProgress(progress: MicrosoftLoginProgress): void {
  if (win && !win.isDestroyed()) win.webContents.send('launcher:microsoftLogin', progress)
}
async function scan(): Promise<void> {
  const dir = state.settings.gameDir
  const versions = await scanVersions(dir)
  if (state.settings.gameDir !== dir) return
  state.versions = versions
  if (!versions.some((v) => v.id === state.selected && !v.error))
    state.selected = versions.find((v) => !v.error)?.id ?? ''
}
async function checkJava(): Promise<typeof state.java> {
  const path = state.settings.javaPath
  const dir = state.settings.gameDir
  const selected = state.selected
  const overrides = effectiveLaunch(dir, selected)
  const java = await detectJava(
    overrides.javaPath || path || undefined,
    dir,
    overrides.javaMajor ?? state.versions.find((v) => v.id === selected)?.javaMajor,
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
  initializeInstances(dataDir)
  let savedKind: string | undefined
  if (existsSync(configFile)) {
    let saved
    try {
      saved = JSON.parse(readFileSync(configFile, 'utf8'))
    } catch {
      throw new Error('启动器配置损坏：' + configFile)
    }
    Object.assign(state, {
      settings: {
        ...defaultSettings,
        ...saved.settings,
        colorMode: saved.settings?.colorMode === 'light' ? 'light' : 'dark',
        interfaceSounds: saved.settings?.interfaceSounds !== false
      },
      appearance: { ...appearanceDefaults, ...saved.appearance },
      network: { ...networkDefaults, ...saved.network },
      username: saved.username || 'Player',
      selected: saved.selected || '',
      clientId: saved.clientId || state.clientId,
      servers: saved.servers || [],
      tasks: (saved.tasks || []).map((task: InstallTask) =>
        ['queued', 'running'].includes(task.status)
          ? { ...task, status: 'cancelled', stage: '上次退出时中断' }
          : task
      ),
      logs: saved.logs || [],
      launches: saved.launches || 0
    })
    previouslyLicensed = Boolean(saved.previouslyLicensed)
    savedKind = saved.activeAccount
  }
  state.savedMicrosoft = await restoreAccount()
  activeKind = savedKind ?? (state.savedMicrosoft ? 'microsoft' : 'local')
  state.microsoft = activeKind === 'microsoft' ? state.savedMicrosoft : null
  if (activeKind === 'third') state.third = await restoreThird()
  setNetwork(state.network)
  await scan().catch((error) => log(String(error)))
  log('启动器已就绪')
  persist()
}
const purchaseUrl = 'https://www.minecraft.net/zh-hans/store/minecraft-java-bedrock-edition-pc'
const sponsorUrl = 'https://meloong.com/afd/a/LTCat'
const microsoftVerificationUrls = [
  'https://www.microsoft.com/link',
  'https://microsoft.com/link',
  'https://microsoft.com/devicelogin',
  'https://www.microsoft.com/devicelogin',
  'https://aka.ms/devicelogin'
]
async function openExternal(value: string): Promise<void> {
  const url = new URL(value)
  if (
    ![
      purchaseUrl,
      sponsorUrl,
      'https://github.com/Meloong-Git/PCL',
      minecraftAssetsUrl,
      ...microsoftVerificationUrls,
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
    if (queue.busy || launching) throw new Error('请在当前任务结束后切换游戏目录。')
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
  if (patch.colorMode !== undefined) {
    if (patch.colorMode !== 'dark' && patch.colorMode !== 'light') throw Error('无效的显示模式。')
    next.colorMode = patch.colorMode
  }
  if (typeof patch.isolated === 'boolean') next.isolated = patch.isolated
  if (typeof patch.interfaceSounds === 'boolean') next.interfaceSounds = patch.interfaceSounds
  if (next.gameDir !== previous.gameDir) {
    const versions = await scanVersions(next.gameDir)
    if (queue.busy || launching || state.settings !== previous)
      throw new Error('启动器状态已更新，请重试目录切换。')
    state.versions = versions
    state.selected = versions.find((v) => !v.error)?.id || ''
  }
  if (next.gameDir !== previous.gameDir) rememberRoot(previous.gameDir, next.gameDir)
  state.settings = next
  persist()
  if (next.colorMode !== previous.colorMode) {
    nativeTheme.themeSource = next.colorMode
    win?.setBackgroundColor(windowBackground[next.colorMode])
  }
  broadcast()
  if (next.javaPath !== previous.javaPath || next.gameDir !== previous.gameDir) await checkJava()
}
const queue = new TaskQueue({
  add(task) {
    state.tasks = [
      task,
      ...state.tasks.filter((v, i) => i < 60 || v.status === 'running' || v.status === 'queued')
    ]
  },
  update(save) {
    if (save) persist()
    broadcast()
  },
  async installed(id) {
    await scan()
    if (state.versions.some((v) => v.id === id && !v.error)) state.selected = id
    await checkJava()
  },
  log
})
type Work = (progress: (p: InstallProgress) => void, signal: AbortSignal) => Promise<string | void>
const runTask = (label: string, work: Work, loader?: InstallTask['loader']): Promise<void> => {
  if (launching) throw Error('请等待游戏启动准备完成后再开始安装。')
  const root = state.settings.gameDir
  return queue.add(
    label,
    (p, s) => {
      if (state.settings.gameDir !== root)
        throw Error('任务对应的游戏目录已切换，请在原目录重新提交。')
      return work(p, s)
    },
    loader
  )
}
async function refresh(): Promise<void> {
  await scan()
  await checkJava()
  persist()
  broadcast()
}
async function selectRoot(path: string): Promise<void> {
  knownDirs.add(path)
  await settings({ gameDir: path })
}
async function activateDirectory(root: string): Promise<void> {
  rememberRoot(state.settings.gameDir, root)
  state.settings = { ...state.settings, gameDir: root }
  state.selected = ''
  await refresh()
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
    title: '导入整合包或客户端压缩包',
    properties: ['openFile'],
    filters: [{ name: '整合包与客户端', extensions: ['mrpack', 'zip'] }]
  })
  if (result.canceled || !result.filePaths[0]) return
  const path = result.filePaths[0]
  await runTask(basename(path), (progress, signal) =>
    installModpack(
      state.settings.gameDir,
      path,
      progress,
      signal,
      packOptions(win, state.settings.javaPath, activateDirectory)
    )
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
  if (launching || queue.busy) throw new Error('请等待当前任务完成。')
  if (!state.versions.some((v) => v.id === state.selected))
    throw new Error('请先安装或选择游戏版本。')
  const selected = state.versions.find((v) => v.id === state.selected)!
  if (selected.error) throw Error(selected.error)
  const cfg = effectiveLaunch(state.settings.gameDir, state.selected)
  if ((activeKind === 'third' && !state.third) || (activeKind === 'microsoft' && !state.microsoft))
    throw Error('保存的认证状态不可用，请重新登录或选择离线账户。')
  const authKind = state.third?.provider || (state.microsoft ? 'microsoft' : 'offline')
  if (cfg.loginMode && cfg.loginMode !== 'any' && cfg.loginMode !== authKind)
    throw Error('此实例要求 ' + cfg.loginMode + ' 登录，请切换玩家账户。')
  if (
    state.third &&
    (cfg.loginMode === 'authlib' || cfg.loginMode === 'nide') &&
    cfg.authServer &&
    cfg.authServer.replace(/\/$/, '') !== state.third.server.replace(/\/$/, '')
  )
    throw Error('当前账户与实例配置的认证服务器不同。')
  if (server) server = serverAddress(server)
  launching = true
  const versionId = state.selected
  const workDir = gameWorkDir()
  const launchRoot = state.settings.gameDir
  try {
    const third = state.third ? await thirdForLaunch() : null
    const account = third?.account ?? (state.microsoft ? await gameAccount(true) : null)
    const started = Date.now()
    const required = cfg.javaMajor ?? selected.javaMajor
    const manual = cfg.javaPath ?? state.settings.javaPath
    if (!manual) {
      const installed = await detectJava(undefined, launchRoot, required, versionId)
      if (!installed || installed.major < required) {
        const choice = await dialog.showMessageBox(win!, {
          message: '此实例需要 Java ' + required,
          detail: '将匹配的 Mojang 运行时安装到当前游戏目录后继续启动。',
          buttons: ['安装并启动', '取消'],
          cancelId: 1
        })
        if (choice.response !== 0) throw Error('已取消启动')
        await queue.add('Java ' + required, async (progress, signal) => {
          await installJava(launchRoot, required, progress, signal, versionId)
        })
        await checkJava()
      }
    }
    const offlineUuid = await applyOfflineSkin(
      launchRoot,
      versionId,
      workDir,
      !account,
      state.username
    )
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
      trustedJvmArgs: third?.jvm,
      offlineUuid,
      launcherSize: win
        ? { width: win.getContentSize()[0], height: win.getContentSize()[1] }
        : undefined,
      onStarted(behavior) {
        if (behavior === 'hide') win?.hide()
        else if (behavior === 'minimize') win?.minimize()
        else if (behavior === 'quit') app.quit()
      },
      onExit: (code, logPath) => {
        if (cfg.behavior === 'hide') win?.show()
        if (code !== 0)
          void collectCrash(workDir, logPath, started)
            .then(async (r) => {
              lastDiagnostic = r
              await rememberCrash(r)
            })
            .catch((e) => log('收集诊断信息失败 · ' + message(e)))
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
  return selected && (selected.isolated ?? state.settings.isolated)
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
  on('cancel', (id?: string) => queue.cancel(id))
  on('select', async (id: string) => {
    if (launching) throw Error('启动准备进行中，请稍后切换实例。')
    if (!state.versions.some((v) => v.id === id && !v.error))
      throw new Error('实例不可用，请先修复。')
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
    activeKind = 'local'
    state.third = null
    state.username = name
    state.microsoft = null
    persist()
    broadcast()
  })
  on('useMicrosoft', () => {
    if (!state.savedMicrosoft) throw new Error('请先登录微软账户。')
    activeKind = 'microsoft'
    state.third = null
    state.microsoft = state.savedMicrosoft
    persist()
    broadcast()
  })
  on('login', async (id: string) => {
    const window = win!
    const name = await signIn(
      id,
      (device) => {
        if (!microsoftVerificationUrls.includes(device.url.replace(/\/$/, '')))
          throw new Error('微软返回了无法识别的验证页地址，请重新登录。')
        let copied = false
        try {
          clipboard.writeText(device.code)
          copied = true
        } catch {
          // The code is also selectable in the verification prompt.
        }
        microsoftProgress({ stage: 'browser', ...device, copied })
      },
      (stage) => {
        microsoftProgress({ stage })
        if (stage === 'xbox' && !window.isDestroyed()) {
          if (window.isMinimized()) window.restore()
          window.focus()
        }
      }
    )
    if (!name) return false
    state.microsoft = name
    activeKind = 'microsoft'
    state.third = null
    state.savedMicrosoft = state.microsoft
    state.clientId = id
    previouslyLicensed = true
    log('微软账户已登录')
    persist()
    broadcast()
    if (!window.isDestroyed())
      window.webContents.send('launcher:notice', '已登录微软账户 · ' + name)
    return true
  })
  on('cancelLogin', cancelSignIn)
  on('logout', async () => {
    state.savedMicrosoft = await logout()
    activeKind = 'local'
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
  const ctx = {
    state: () => state,
    window: () => win,
    workDir: gameWorkDir,
    refresh,
    runTask,
    runTransfer: (label: string, work: Work) => queue.add(label, work, undefined, true),
    activateDirectory
  }
  registerResources(ctx)
  registerComponents(ctx)
  registerInstances({
    on,
    state,
    getWindow: () => win,
    dataDir,
    refresh,
    selectRoot,
    isBusy: () => queue.busy || launching,
    authorizeJava: (p) => knownJava.has(p)
  })
  on('network', (n: NetworkConfig) => {
    setNetwork(n)
    state.network = { ...n }
    persist()
    broadcast()
  })
  on('appearance', async (p: Partial<Appearance>) => {
    const a = { ...state.appearance }
    if (typeof p.title === 'string')
      a.title = p.title.trim().slice(0, 60) || appearanceDefaults.title
    if (p.volume !== undefined && Number.isFinite(p.volume))
      a.volume = Math.min(1, Math.max(p.volume, 0))
    if (Array.isArray(p.hidden))
      a.hidden = p.hidden.filter((x) =>
        ['versions', 'downloads', 'multiplayer', 'tasks', 'more'].includes(x)
      )
    if (p.homeUrl !== undefined) a.homeUrl = p.homeUrl ? checkPageUrl(p.homeUrl) : ''
    if (typeof p.useRemote === 'boolean') a.useRemote = p.useRemote
    for (const k of ['homeFile', 'music', 'background'] as const) if (p[k] === '') a[k] = ''
    state.appearance = a
    win?.setTitle(a.title)
    persist()
    broadcast()
    return a
  })
  on('contentPick', async (k: 'background' | 'music' | 'homeFile') => {
    const value = await chooseContent(k, win!)
    if (value) {
      state.appearance = {
        ...state.appearance,
        [k]: value,
        ...(k === 'homeFile' ? { useRemote: false } : {})
      }
      persist()
      broadcast()
    }
    return state.appearance
  })
  on('homeLoad', () => loadHomepage(state.appearance))
  on('homeExample', () => exportHomeExample(win!))
  on('helpArticles', extraHelp)
  on('helpFolder', openHelpFolder)
  on('contentLink', (raw: string) => {
    const u = new URL(raw)
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
      throw Error('网页地址无效')
    return shell.openExternal(u.href)
  })
  on('msAccounts', microsoftAccounts)
  on('switchMs', async (id: string) => {
    const name = await selectMsAccount(id, (stage) => microsoftProgress({ stage }))
    if (!name) return false
    state.savedMicrosoft = state.microsoft = name
    state.third = null
    activeKind = 'microsoft'
    persist()
    broadcast()
    return true
  })
  on('removeMs', async (id: string) => {
    state.savedMicrosoft = await logout(id)
    if (activeKind === 'microsoft') {
      state.microsoft = state.savedMicrosoft
      if (!state.microsoft) activeKind = 'local'
    }
    persist()
    broadcast()
  })
  on('savedThird', restoreThird)
  on('useThird', async () => {
    const id = await restoreThird()
    if (!id) throw Error('未找到可用的第三方账户。')
    state.third = id
    state.microsoft = null
    activeKind = 'third'
    persist()
    broadcast()
  })
  on('thirdLogin', async (k: 'authlib' | 'nide', url: string, user: string, pass: string) => {
    state.third = await loginThird(win!, k, url, user, pass)
    state.microsoft = null
    activeKind = 'third'
    persist()
    broadcast()
  })
  on('forgetThird', async () => {
    await forgetThird()
    if (activeKind === 'third') activeKind = 'local'
    state.third = null
    persist()
    broadcast()
  })
  on('skinAvatar', () => skinAvatar(state.microsoft, !!state.third))
  on('skinStatus', (online: boolean) => skinStatus(online && !!state.microsoft, !!state.third))
  on(
    'offlineSkin',
    (k: Parameters<typeof changeOffline>[1], name: string, model?: 'auto' | 'classic' | 'slim') =>
      changeOffline(win!, k, name, model)
  )
  on('onlineSkin', (a: string, v: string) => {
    if (!state.microsoft) throw Error('请先切换到微软账户')
    return changeOnline(win!, a, v)
  })
  on('updateApp', updateApp)
  on('customDownload', (url: string) => customDownload(win!, url, ctx.runTransfer))
  on('cleanAssets', (remove: boolean) => cleanAssets(state.appearance, remove === true))
  on('diagnose', async (kind: string) => {
    if (kind === 'last') return lastDiagnostic ?? lastCrash()
    if (kind === 'current') lastDiagnostic = await collectCrash(gameWorkDir())
    else if (kind === 'import') {
      const r = await dialog.showOpenDialog(win!, {
        properties: ['openFile'],
        filters: [{ name: '日志和诊断报告', extensions: ['log', 'txt', 'zip'] }]
      })
      if (r.canceled) return null
      lastDiagnostic = await importReport(r.filePaths[0])
    } else if (kind === 'export') {
      const value = lastDiagnostic ?? (await lastCrash())
      if (!value) throw Error('没有可导出的诊断信息')
      await exportReport(win!, value)
      return value
    } else throw Error('无效诊断操作')
    return lastDiagnostic
  })
  on('drop', dropFiles)
}

async function handleScript(argv: string[]): Promise<void> {
  const target = parseLaunchRequest(argv, state.settings.gameDir)
  if (!target) return
  if (queue.busy || launching) throw Error('请等待当前任务完成')
  if (state.settings.gameDir !== target.root) await selectRoot(target.root)
  if (!state.versions.some((v) => v.id === target.id && !v.error))
    throw Error('脚本指定的实例不存在或已损坏')
  state.selected = target.id
  persist()
  broadcast()
  await launch()
}
async function dropFiles(paths: string[]): Promise<string> {
  if (
    !Array.isArray(paths) ||
    !paths.length ||
    paths.length > 200 ||
    !paths.every((x) => typeof x === 'string' && isAbsolute(x))
  )
    throw Error('请拖入本地文件')
  if (paths.every((p) => extname(p).toLowerCase() === '.jar')) {
    const dir = modDir()
    await mkdir(dir, { recursive: true })
    for (const p of paths) await copyFile(p, join(dir, basename(p)), constants.COPYFILE_EXCL)
    return '已导入 ' + paths.length + ' 个模组'
  }
  if (paths.length !== 1) throw Error('请一次拖入一份主页、整合包或报告。')
  const file = paths[0],
    ext = extname(file).toLowerCase()
  if (ext === '.json' || ext === '.xaml') {
    state.appearance = {
      ...state.appearance,
      homeFile: await importContent('homeFile', file),
      useRemote: false
    }
    persist()
    broadcast()
    return '已导入自定义主页'
  }
  let diagnostic = ext === '.log' || ext === '.txt'
  if (ext === '.zip') {
    const archive = await ZipArchive.open(file, 2 ** 31)
    try {
      const hasPack = archive.entries.some((e) =>
        /(?:^|\/)(?:modrinth\.index\.json|manifest\.json|mmc-pack\.json|modpack\.(?:json|mrpack|zip)|mcbbs\.packmeta)$|(?:^|\/)versions\/[^/]+\/[^/]+\.json$/i.test(
          e.name
        )
      )
      diagnostic = !hasPack && archive.entries.some((e) => /\.(?:log|txt)$/i.test(e.name))
    } finally {
      await archive.close()
    }
  }
  if (diagnostic) {
    lastDiagnostic = await importReport(file)
    await rememberCrash(lastDiagnostic)
    return '诊断报告'
  }
  if (ext === '.zip' || ext === '.mrpack') {
    await runTask(basename(file), (p, s) =>
      installModpack(
        state.settings.gameDir,
        file,
        p,
        s,
        packOptions(win, state.settings.javaPath, activateDirectory)
      )
    )
    return '整合包导入完成'
  }
  throw Error('支持 JAR 模组、ZIP/MRPACK 整合包、主页和错误报告。')
}
function createWindow(): void {
  nativeTheme.themeSource = state.settings.colorMode
  win = new BrowserWindow({
    width: 1160,
    height: 780,
    minWidth: 840,
    minHeight: 600,
    show: false,
    title: state.appearance.title,
    icon,
    frame: process.platform === 'darwin',
    backgroundColor: windowBackground[state.settings.colorMode],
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
  window.webContents.on('did-start-navigation', (event) => {
    if (event.isMainFrame && !event.isSameDocument) cancelSignIn()
  })
  window.webContents.on('render-process-gone', cancelSignIn)
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== page) event.preventDefault()
  })
  window.on('ready-to-show', () => window.show())
  window.webContents.once('did-finish-load', () => {
    void startupUpdates((msg) => window.webContents.send('launcher:notice', msg)).catch((e) =>
      log('检查更新失败 · ' + message(e))
    )
  })
  window.on('closed', () => {
    win = null
    cancelAuth()
  })
  optimizer.watchWindowShortcuts(window)
  void window.loadURL(page)
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_event, argv) => {
    if (win) void handleScript(argv).catch((e) => dialog.showErrorBox('启动脚本', message(e)))
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app
    .whenReady()
    .then(async () => {
      electronApp.setAppUserModelId('app.fangjing.launcher')
      await initialize()
      storeMediaProtocol(() => state.appearance)
      register()
      createWindow()
      void handleScript(process.argv).catch((e) => dialog.showErrorBox('启动脚本', message(e)))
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
    queue.stop()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
