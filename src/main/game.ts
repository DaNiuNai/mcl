import { execFile, spawn } from 'node:child_process'
import { constants as osConstants, freemem, setPriority, totalmem } from 'node:os'
import { effectiveLaunch, instanceInfo } from './instances-config'
import type { WindowBehavior } from '../shared/instances'
import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, open, readdir, rm, symlink } from 'node:fs/promises'
import { basename, delimiter, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { libraryFiles, localVersion, rulesAllow, safeId } from './game-metadata'
import type { Argument } from './game-metadata'
import { extractNativeJar } from './game-natives'
import { componentFor, managedJava, needsIntelJava } from './game-java'
import type { JavaRuntime } from './game-java'

export type { JavaRuntime } from './game-java'
export { installJava } from './game-java'

export { scanVersions } from './game-metadata'
export type { CatalogVersion, InstalledVersion } from './game-metadata'
export { listCatalog, installVersion, installFabric } from './game-install'
export type { InstallProgress } from './game-install'

const execute = promisify(execFile)

async function inspectJava(path: string): Promise<JavaRuntime | null> {
  try {
    const consoleJava =
      process.platform === 'win32' ? path.replace(/javaw\.exe$/i, 'java.exe') : path
    const { stdout, stderr } = await execute(consoleJava, ['-version'], {
      windowsHide: true,
      timeout: 5000
    })
    const version = (stderr + stdout).match(/(?:openjdk|java) version "([^"]+)"/i)?.[1]
    if (!version) return null
    const major = Number.parseInt(version.replace(/^1\./, ''), 10)
    return Number.isFinite(major) ? { path, version, major } : null
  } catch {
    return null
  }
}

export async function detectJava(
  javaPath?: string,
  gameDir?: string,
  requiredMajor?: number,
  versionId?: string
): Promise<JavaRuntime | null> {
  if (gameDir && requiredMajor) {
    const component = await componentFor(gameDir, versionId, requiredMajor)
    return chooseJava(requiredMajor, gameDir, javaPath, component).catch(() => null)
  }
  if (gameDir && !javaPath) {
    const runtime = await managedJava(gameDir)
    if (runtime) return runtime
  }
  return findSystemJava(javaPath)
}
async function findSystemJava(javaPath?: string): Promise<JavaRuntime | null> {
  if (javaPath) return inspectJava(javaPath)
  const executable = process.platform === 'win32' ? 'java.exe' : 'java'
  const candidates = new Set<string>()
  if (process.env.JAVA_HOME) candidates.add(join(process.env.JAVA_HOME, 'bin', executable))
  // Resolve PATH entries to a concrete executable for the settings view.
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean))
    candidates.add(join(dir, executable))
  for (const candidate of candidates) {
    if (
      await access(candidate).then(
        () => true,
        () => false
      )
    ) {
      const runtime = await inspectJava(candidate)
      if (runtime) return runtime
    }
  }
  return null
}

async function chooseJava(
  required: number,
  gameDir: string,
  custom?: string,
  component?: string
): Promise<JavaRuntime> {
  const managed = !custom && (await managedJava(gameDir, required, component))
  if (managed) return managed
  const intel = needsIntelJava(component)
  let java = await findSystemJava(custom)
  if (!custom && (!java || java.major !== required || intel)) {
    const executable = process.platform === 'win32' ? 'java.exe' : 'java'
    const roots =
      process.platform === 'linux'
        ? ['/usr/lib/jvm']
        : process.platform === 'win32'
          ? ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu'].map((vendor) =>
              join(process.env.ProgramFiles ?? 'C:\\Program Files', vendor)
            )
          : []
    const candidates = new Set<string>()
    if (process.platform === 'darwin') {
      try {
        const { stdout } = await execute(
          '/usr/libexec/java_home',
          [
            '-F',
            '-v',
            required === 8 ? '1.8' : String(required),
            ...(intel ? ['-a', 'x86_64'] : [])
          ],
          { timeout: 3000 }
        )
        candidates.add(join(stdout.trim(), 'bin', executable))
      } catch {
        /* No matching registered JDK. */
      }
    }
    for (const root of roots) {
      const folders = await readdir(root).catch(() => [])
      for (const folder of folders) candidates.add(join(root, folder, 'bin', executable))
    }
    for (const candidate of candidates) {
      const runtime = await inspectJava(candidate)
      if (runtime?.major === required) {
        java = runtime
        break
      }
      if (runtime && (!java || (java.major < required && runtime.major >= required))) java = runtime
    }
  }
  if (!java) throw new Error('未找到可用的 Java，请在设置中选择 Java ' + required + ' 的可执行文件')
  if (java.major < required)
    throw new Error('此版本需要 Java ' + required + ' 或更高版本，当前是 Java ' + java.major)
  if (intel) {
    const output = await execute(java.path, ['-XshowSettings:properties', '-version'], {
      timeout: 5000
    })
    if (!/os\.arch\s*=\s*(?:x86_64|amd64)/i.test(output.stderr + output.stdout)) {
      throw new Error(
        '该游戏使用 Intel 原生库，请为此实例下载匹配的 Java 17（x64），或选择已安装的 x64 JDK'
      )
    }
  }
  return java
}

export interface LaunchOptions {
  gameDir: string
  versionId: string
  username: string
  javaPath?: string
  memoryMb?: number
  width?: number
  height?: number
  isolated?: boolean
  account?: {
    uuid: string
    accessToken: string
    xuid?: string
    clientId?: string
    userType?: string
  }
  offlineUuid?: string
  trustedJvmArgs?: string[]
  launcherSize?: { width: number; height: number }
  onStarted?: (behavior: WindowBehavior) => void
  server?: string
  onExit?: (exitCode: number | null, logPath: string) => void
}

const activeGames = new Map<string, Map<string, Set<number>>>()
export function versionActive(root: string, id?: string): boolean {
  const games = activeGames.get(resolve(root))
  return !!games && (id ? !!games.get(id)?.size : games.size > 0)
}
export function splitLaunchArgs(text: string): string[] {
  const args: string[] = []
  let token = '',
    quote = '',
    started = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '\\' && i + 1 < text.length && ['"', "'"].includes(text[i + 1])) {
      token += text[++i]
      started = true
      continue
    }
    if (quote) {
      if (char === quote) quote = ''
      else token += char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      started = true
    } else if (/\s/.test(char)) {
      if (started) args.push(token)
      token = ''
      started = false
    } else {
      token += char
      started = true
    }
  }
  if (quote) throw new Error('启动参数包含未闭合的引号。')
  if (started) args.push(token)
  return args
}
async function beforeLaunch(
  command: string,
  wait: boolean,
  cwd: string,
  root: string,
  id: string,
  fd: number,
  java: string
): Promise<void> {
  const win = process.platform === 'win32'
  const child = spawn(
    win ? process.env.ComSpec || 'cmd.exe' : '/bin/sh',
    win ? ['/d', '/s', '/c', command] : ['-c', command],
    {
      cwd,
      env: {
        ...process.env,
        MCL_GAME_DIR: cwd,
        MCL_ROOT: root,
        MCL_VERSION: id,
        INST_MC_DIR: cwd,
        INST_DIR: join(root, 'versions', id),
        INST_ID: id,
        INST_NAME: id,
        INST_JAVA: java
      },
      windowsHide: true,
      stdio: ['ignore', fd, fd]
    }
  )
  await new Promise<void>((accept, reject) => {
    child.once('error', reject)
    if (wait)
      child.once('exit', (code) =>
        code === 0 ? accept() : reject(new Error('启动前命令退出，退出码 ' + code))
      )
    else
      child.once('spawn', () => {
        child.unref()
        accept()
      })
  })
}

export function offlineUuid(name: string): string {
  const bytes = createHash('md5')
    .update('OfflinePlayer:' + name)
    .digest()
  bytes[6] = (bytes[6] & 0x0f) | 0x30
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return bytes.toString('hex')
}

function expandArguments(
  args: Argument[],
  values: Record<string, string>,
  features: Record<string, boolean>
): string[] {
  return args
    .flatMap((arg) =>
      typeof arg === 'string' ? [arg] : rulesAllow(arg.rules, features) ? arg.value : []
    )
    .map((value) =>
      value.replace(/\$\{([^}]+)\}/g, (original, key: string) => values[key] ?? original)
    )
}

async function requireFile(path: string): Promise<void> {
  try {
    await access(path)
  } catch {
    throw new Error('游戏文件缺失：' + basename(path) + '，请重新安装或补全此版本')
  }
}

export async function launchGame(
  options: LaunchOptions
): Promise<{ pid: number; logPath: string }> {
  const id = safeId(options.versionId)
  const root = resolve(options.gameDir)
  const username = options.username.trim()
  if (options.account?.userType === 'mojang') {
    if (!username || username.length > 16 || /[\p{Cc}\p{Cf}]/u.test(username))
      throw new Error('认证服务器返回了无效角色名。')
  } else if (!/^[a-zA-Z0-9_]{1,16}$/.test(username))
    throw new Error('角色名限 1～16 个英文字母、数字或下划线')
  const v = await localVersion(root, id)
  if (!v.mainClass || (!v.minecraftArguments && !v.arguments?.game?.length))
    throw new Error('版本描述文件不含完整的启动信息')
  const config = effectiveLaunch(root, id)
  const info = await instanceInfo(root, id, v)
  const minJava = v.javaVersion?.majorVersion ?? 8
  if (config.javaMajor && config.javaMajor < minJava)
    throw new Error('实例要求 Java ' + minJava + ' 或更高版本。')
  const java = await chooseJava(
    config.javaMajor || minJava,
    root,
    config.javaPath ?? options.javaPath,
    v.javaVersion?.component
  )
  const versionDir = join(root, 'versions', id)
  const workDir = (info.isolated ?? options.isolated) ? versionDir : root
  const server = options.server || config.server
  const size =
    config.windowMode === 'custom'
      ? { width: config.width || 854, height: config.height || 480 }
      : config.windowMode === 'launcher'
        ? options.launcherSize || { width: 1160, height: 780 }
        : options
  const jarId = safeId(v.jar ?? id)
  const jar = join(root, 'versions', jarId, jarId + '.jar')
  const libDir = join(root, 'libraries')
  const libraries = libraryFiles(libDir, v.libraries)
  await Promise.all([jar, ...libraries.map(({ path }) => path)].map(requireFile))
  const assets = join(root, 'assets')
  const index = safeId(v.assetIndex?.id ?? v.assets ?? 'legacy')
  if (v.assetIndex) await requireFile(join(assets, 'indexes', index + '.json'))
  // Pre-1.6 clients resolve resources relative to the working directory.
  if (workDir !== root && index === 'pre-1.6') {
    await symlink(
      join(root, 'resources'),
      join(workDir, 'resources'),
      process.platform === 'win32' ? 'junction' : 'dir'
    ).catch((error) => {
      if (error.code !== 'EEXIST') throw error
    })
  }
  const logs = join(workDir, 'logs')
  await mkdir(logs, { recursive: true })
  const logPath = join(logs, 'launcher-' + new Date().toISOString().replaceAll(':', '-') + '.log')
  const natives = await mkdtemp(join(versionDir, '.mcl-natives-'))
  let running = false
  try {
    for (const item of libraries)
      if (item.native) await extractNativeJar(item.path, natives, item.native.exclude)
    const account = options.account
    const values: Record<string, string> = {
      auth_player_name: username,
      auth_uuid: account?.uuid.replaceAll('-', '') ?? options.offlineUuid ?? offlineUuid(username),
      auth_access_token: account?.accessToken ?? '0',
      access_token: account?.accessToken ?? '0',
      auth_session: account
        ? 'token:' + account.accessToken + ':' + account.uuid.replaceAll('-', '')
        : '0',
      auth_xuid: account?.xuid ?? '',
      clientid: account?.clientId ?? '',
      user_type: account ? account.userType || 'msa' : 'legacy',
      user_properties: '{}',
      profile_properties: '{}',
      version_name: id,
      version_type: v.type ?? 'custom',
      game_directory: workDir,
      assets_root: assets,
      assets_index_name: index,
      game_assets: join(assets, 'virtual', index),
      library_directory: libDir,
      libraries_directory: libDir,
      natives_directory: natives,
      primary_jar: jar,
      classpath: [
        ...new Set(libraries.filter((lib) => !lib.native).map((lib) => lib.path)),
        jar
      ].join(delimiter),
      classpath_separator: delimiter,
      launcher_name: 'MCL',
      launcher_version: '1.0',
      resolution_width: String(size.width ?? 854),
      resolution_height: String(size.height ?? 480),
      quickPlayMultiplayer: server ?? '',
      quickPlayPath: join(logs, 'quickPlay.json')
    }
    const features = {
      has_custom_resolution: !!(size.width || size.height),
      is_quick_play_multiplayer: !!server,
      has_quick_plays_support: !!server
    }
    const defaultJvm = [
      ...(process.platform === 'darwin' &&
      v.libraries?.some((lib) => lib.name.startsWith('org.lwjgl:lwjgl:'))
        ? ['-XstartOnFirstThread']
        : []),
      '-Djava.library.path=${natives_directory}',
      '-cp',
      '${classpath}'
    ]
    const jvm = expandArguments(
      v.arguments?.jvm?.length ? v.arguments.jvm : defaultJvm,
      values,
      features
    )
    // Forge's bootstrap excludes the unpatched client from its module layer. Its profile
    // assumes the client JAR is named after the selected instance, which inherited installs share.
    const ignorePrefix = '-DignoreList='
    const ignoreIndex = jvm.findIndex((arg) => arg.startsWith(ignorePrefix))
    if (ignoreIndex >= 0 && jarId !== id) {
      const ignored = new Set(jvm[ignoreIndex].slice(ignorePrefix.length).split(','))
      if (ignored.has(id + '.jar')) {
        ignored.add(basename(jar))
        jvm[ignoreIndex] = ignorePrefix + [...ignored].join(',')
      }
    }
    const game = expandArguments(
      v.arguments?.game?.length
        ? v.arguments.game
        : (v.minecraftArguments ?? '').trim().split(/\s+/),
      values,
      features
    )
    if (server && !game.includes('--quickPlayMultiplayer')) {
      // URL handles IPv6 bracket notation as well as optional ports.
      const url = new URL('minecraft://' + server)
      if (!url.hostname || url.username || url.password || url.pathname || url.search || url.hash)
        throw new Error('服务器地址无效')
      game.push('--server', url.hostname.replace(/^\[|\]$/g, ''))
      if (url.port) game.push('--port', url.port)
    }
    if (features.has_custom_resolution && !game.includes('--width'))
      game.push('--width', values.resolution_width, '--height', values.resolution_height)
    const logging = v.logging?.client
    if (logging) {
      const config = join(assets, 'log_configs', safeId(logging.file.id))
      await requireFile(config)
      jvm.push(logging.argument.replace('${path}', config))
    }
    if (config.windowMode === 'fullscreen' && !game.includes('--fullscreen'))
      game.push('--fullscreen')
    if (config.gc === 'g1') jvm.push('-XX:+UseG1GC')
    if (config.gc === 'zgc') {
      if (java.major < 15) throw new Error('ZGC 需要 Java 15 或以上。')
      jvm.push('-XX:+UseZGC')
    }
    const memory =
      config.memoryMode === 'auto'
        ? Math.max(
            512,
            Math.min(
              8192,
              Math.floor(
                Math.min(totalmem() * 0.3, freemem() * 0.7 + 1024 ** 3) / 1024 ** 2 / 256
              ) * 256
            )
          )
        : Math.round(config.memoryMb ?? options.memoryMb ?? 2048)
    const extraJvm = splitLaunchArgs(config.jvmArgs || '')
    const extraGame = splitLaunchArgs(config.gameArgs || '')

    if (!Number.isFinite(memory) || memory < 512 || memory > 16384)
      throw new Error('游戏内存必须介于 512 MB 和 16 GB 之间')
    const log = await open(logPath, 'a', 0o600)
    try {
      if (config.beforeCommand)
        await beforeLaunch(
          config.beforeCommand,
          config.waitCommand !== false,
          workDir,
          root,
          id,
          log.fd,
          java.path
        )
      const child = spawn(
        java.path,
        [
          ...jvm,
          '-Xmx' + memory + 'M',
          ...extraJvm,
          ...(options.trustedJvmArgs || []),
          v.mainClass,
          ...game,
          ...extraGame
        ],
        {
          cwd: workDir,
          stdio: ['ignore', log.fd, log.fd],
          windowsHide: true,
          detached: true
        }
      )
      await new Promise<void>((accept, reject) => {
        child.once('error', reject)
        child.once('spawn', accept)
      })
      running = true
      const games = activeGames.get(root) || new Map<string, Set<number>>()
      activeGames.set(root, games)
      const pids = games.get(id) || new Set<number>()
      games.set(id, pids)
      pids.add(child.pid!)
      child.once('exit', (code) => {
        pids.delete(child.pid!)
        if (!pids.size) games.delete(id)
        if (!games.size) activeGames.delete(root)
        void rm(natives, { recursive: true, force: true }).catch(() => undefined)
        options.onExit?.(code, logPath)
      })
      if (config.priority && config.priority !== 'normal') {
        try {
          setPriority(
            child.pid!,
            config.priority === 'high'
              ? osConstants.priority.PRIORITY_HIGH
              : osConstants.priority.PRIORITY_BELOW_NORMAL
          )
        } catch {
          await log.write('系统拒绝更改进程优先级，继续以默认优先级运行。\n')
        }
      }
      options.onStarted?.(config.behavior || 'keep')
      child.unref()
      return { pid: child.pid!, logPath }
    } finally {
      await log.close()
    }
  } finally {
    if (!running) await rm(natives, { recursive: true, force: true })
  }
}
