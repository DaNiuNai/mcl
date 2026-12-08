import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { getDownloadProxy } from '../downloads/network'
import { createHash, randomUUID } from 'node:crypto'
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { writeZip } from '../archives/zip-writer'
import { ZipArchive } from '../archives/zip-reader'
import { detectJava, versionActive } from '../game/launch'
import { installJava } from '../game/java-runtime'
import { obtain, request, installVersion, batch, matches } from '../game/install'
import type { Progress } from '../game/install'
import { safeId, libraryFiles, fileUnder, localVersion } from '../game/metadata'
import type { Version } from '../game/metadata'
import { prismProfile, optifineBuilds, listComponents } from './catalog'
import type { PrismProfile, PrismKind } from './catalog'

async function writeVersion(root: string, v: Version, signal?: AbortSignal): Promise<string> {
  if (versionActive(root, v.id)) throw new Error('请退出正在运行的 ' + v.id + ' 再更改组件。')
  const dir = join(root, 'versions', safeId(v.id))
  await mkdir(dir, { recursive: true })
  const temp = join(dir, '.profile-' + randomUUID())
  try {
    await writeFile(temp, JSON.stringify(v), { flag: 'wx', signal })
    signal?.throwIfAborted()
    await rename(temp, join(dir, v.id + '.json'))
  } finally {
    await rm(temp, { force: true })
  }
  return v.id
}

async function populateLibraries(
  root: string,
  libs: NonNullable<Version['libraries']>,
  progress: Progress,
  signal?: AbortSignal
): Promise<void> {
  const normalized = libs.map((lib) => {
    const fallback = libraryFiles(join(root, 'libraries'), [{ ...lib, downloads: undefined }])[0]
    const art = lib.downloads?.artifact
    if (!fallback || !art || art.path) return lib
    return {
      ...lib,
      downloads: { ...lib.downloads, artifact: { ...art, path: fallback.download.path } }
    }
  })
  await batch(
    libraryFiles(join(root, 'libraries'), normalized),
    '校验加载器依赖',
    progress,
    async (job, active) => {
      const url = job.download.url?.replace(/^http:\/\//, 'https://')
      if (!url) {
        if (!(await matches(job.path, job.download)))
          throw new Error('安装器未生成 ' + basename(job.path))
        return
      }
      let { sha1 } = job.download
      const locations = [url]
      if (url.includes('liteloader.com/')) {
        if (job.download.path?.startsWith('org/ow2/'))
          locations.unshift('https://repo.maven.apache.org/maven2/' + job.download.path)
        locations.push('https://bmclapi2.bangbang93.com/maven/' + job.download.path)
      }
      let failure: unknown
      for (const source of locations) {
        try {
          if (!sha1) {
            const raw = await (await request(source + '.sha1', active)).text()
            sha1 = raw.trim().split(/\s+/)[0]
            if (!/^[a-f0-9]{40}$/i.test(sha1)) {
              sha1 = undefined
              throw new Error('依赖缺少有效校验值')
            }
          }
          await obtain(
            {
              path: job.path,
              download: { ...job.download, url: source, sha1: sha1.toLowerCase() }
            },
            active
          )
          return
        } catch (error) {
          active.throwIfAborted()
          failure = error
        }
      }
      throw failure
    },
    signal
  )
  // Prism occasionally omits Maven paths when they can be derived from the coordinates.
  libs.splice(0, libs.length, ...normalized)
}

async function legacyLoader(
  root: string,
  game: string,
  build: string,
  kind: PrismKind,
  prism: PrismProfile,
  progress: Progress,
  signal?: AbortSignal
): Promise<string> {
  const base: Version = JSON.parse(
    await readFile(join(root, 'versions', game, game + '.json'), 'utf8')
  )
  const libraries = prism.libraries ?? []
  await populateLibraries(root, libraries, progress, signal)
  const tweaks = (prism['+tweakers'] ?? []).flatMap((t) => ['--tweakClass', t])
  const profile: Version = {
    id: game + '-' + kind + '-' + safeId(build),
    inheritsFrom: game,
    jar: game,
    mainClass: prism.mainClass ?? base.mainClass,
    libraries
  }
  if (prism.jarMods?.length) {
    const dir = join(root, 'versions', profile.id)
    await mkdir(dir, { recursive: true })
    const stage = await mkdtemp(join(dir, '.merge-'))
    try {
      const archives = [join(root, 'versions', game, game + '.jar')]
      for (const [i, mod] of prism.jarMods.entries()) {
        if (!mod.downloads?.artifact.sha1) throw new Error('旧版组件缺少文件校验值')
        const path = join(stage, i + '.zip')
        await obtain({ path, download: mod.downloads.artifact }, signal)
        archives.push(path)
      }
      const names = new Map<string, string>()
      let expanded = 0
      for (const [i, path] of archives.entries()) {
        const archive = await ZipArchive.open(path, 256 * 1024 ** 2)
        try {
          const files = archive.entries.filter(
            (e) => !e.name.endsWith('/') && !/^META-INF\/[^/]*\.(?:SF|RSA|DSA|EC)$/i.test(e.name)
          )
          await batch(
            files,
            '合并旧版客户端 JAR',
            progress,
            async (e, active) => {
              expanded += e.size
              if (expanded > 512 * 1024 ** 2) throw new Error('客户端文件过大')
              const dest = fileUnder(join(stage, 'layer-' + i), e.name)
              await mkdir(dirname(dest), { recursive: true })
              await archive.write(e, dest, 0o600, active)
              names.set(e.name, dest)
            },
            signal
          )
        } finally {
          await archive.close()
        }
      }
      const out = join(stage, 'patched.jar')
      await writeZip(
        out,
        [...names].map(([name, path]) => ({ name, path })),
        signal
      )
      signal?.throwIfAborted()
      await rename(out, join(dir, profile.id + '.jar'))
      profile.jar = profile.id
    } finally {
      await rm(stage, { recursive: true, force: true })
    }
  }
  if (base.minecraftArguments)
    profile.minecraftArguments = [base.minecraftArguments, ...tweaks].join(' ')
  else profile.arguments = { game: tweaks }
  return writeVersion(root, profile, signal)
}

async function runInstaller(
  java: string,
  args: string[],
  cwd: string,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted()
  await new Promise<void>((ok, fail) => {
    const child = spawn(java, args, {
      cwd,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, APPDATA: cwd, HOME: cwd, USERPROFILE: cwd }
    })
    let tail = ''
    const append = (chunk: Buffer): void => {
      tail = (tail + chunk.toString('utf8')).slice(-2000)
    }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    const stop = (): void => {
      if (!child.pid) return
      if (process.platform === 'win32') {
        const kill = spawn(
          join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
          ['/PID', String(child.pid), '/T', '/F'],
          { windowsHide: true, stdio: 'ignore' }
        )
        kill.once('error', () => child.kill('SIGKILL'))
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          child.kill('SIGKILL')
        }
      }
    }
    signal?.addEventListener('abort', stop, { once: true })
    if (signal?.aborted) stop()
    child.once('error', fail)
    child.once('close', (code) => {
      signal?.removeEventListener('abort', stop)
      if (signal?.aborted) fail(signal.reason)
      else if (code !== 0)
        fail(new Error('安装器退出（' + code + '）：' + tail.trim().slice(-1000)))
      else ok()
    })
  })
}

async function copyTreeFiles(from: string, to: string, signal?: AbortSignal): Promise<void> {
  await mkdir(to, { recursive: true })
  for (const entry of await readdir(from, { withFileTypes: true })) {
    signal?.throwIfAborted()
    const dest = join(to, safeId(entry.name)),
      source = join(from, entry.name)
    if (entry.isDirectory()) await copyTreeFiles(source, dest, signal)
    else if (entry.isFile()) {
      const part = dest + '.' + randomUUID() + '.part'
      try {
        await copyFile(source, part)
        await rename(part, dest)
      } finally {
        await rm(part, { force: true })
      }
    }
  }
}

async function stagedInstaller(
  root: string,
  game: string,
  kind: 'forge' | 'neoforge' | 'optifine',
  jar: string,
  progress: Progress,
  signal?: AbortSignal,
  javaPath?: string
): Promise<string> {
  const base = join(root, 'versions', safeId(game))
  const v: Version = JSON.parse(await readFile(join(base, game + '.json'), 'utf8'))
  const major = v.javaVersion?.majorVersion ?? 8
  let java = await detectJava(javaPath, root, major, game)
  if (!java || java.major < major) {
    if (javaPath) throw new Error('指定的 Java 不能运行安装器，请选择 Java ' + major + '。')
    java = await installJava(root, major, progress, signal, game)
  }
  const parent = join(root, '.fangjing-installers')
  await mkdir(parent, { recursive: true })
  const staging = await mkdtemp(join(parent, 'work-'))
  try {
    // OptiFine's headless entry point derives the installation path from the OS user home.
    const target =
      kind !== 'optifine'
        ? staging
        : process.platform === 'darwin'
          ? join(staging, 'Library', 'Application Support', 'minecraft')
          : join(staging, '.minecraft')
    const localBase = join(target, 'versions', game)
    await mkdir(localBase, { recursive: true })
    for (const ext of ['.json', '.jar'])
      await copyFile(join(base, game + ext), join(localBase, game + ext))
    await writeFile(
      join(target, 'launcher_profiles.json'),
      JSON.stringify({ profiles: {}, settings: {}, version: 3 })
    )
    progress({ stage: '执行 ' + kind + ' 客户端安装器', completed: 0, total: 1 })
    const args = [
      '-Duser.home=' + staging,
      '-Djava.io.tmpdir=' + staging,
      '-Djava.awt.headless=true',
      '-Djava.net.useSystemProxies=true'
    ]
    if (kind === 'optifine') args.push('-cp', jar, 'optifine.Installer')
    else args.push('-jar', jar, '--installClient', target)
    try {
      await runInstaller(java.path, args, staging, signal)
    } catch (error) {
      signal?.throwIfAborted()
      const configured =
        getDownloadProxy() ||
        process.env.HTTPS_PROXY ||
        process.env.https_proxy ||
        process.env.HTTP_PROXY ||
        process.env.http_proxy
      if (!configured || kind === 'optifine') throw error
      const proxy = new URL(configured)
      if (proxy.protocol !== 'http:' || proxy.username || proxy.password) throw error
      progress({ stage: '使用已配置代理重试官方安装器', completed: 0, total: 1 })
      const flags = ['http', 'https'].flatMap((p) => [
        '-D' + p + '.proxyHost=' + proxy.hostname,
        '-D' + p + '.proxyPort=' + (proxy.port || '80')
      ])
      await runInstaller(java.path, [...flags, ...args], staging, signal)
    }
    const folders = await readdir(join(target, 'versions'), { withFileTypes: true })
    const added = folders.filter((e) => e.isDirectory() && e.name !== game)
    if (added.length !== 1)
      throw new Error('安装器未生成唯一的客户端配置。请检查安装器是否支持该版本。')
    const id = safeId(added[0].name),
      dir = join(target, 'versions', id)
    const profile: Version = JSON.parse(await readFile(join(dir, id + '.json'), 'utf8'))
    if (profile.id !== id || profile.inheritsFrom !== game || !profile.mainClass)
      throw new Error('安装器返回了不匹配的版本配置')
    const libs = join(target, 'libraries')
    if ((await stat(libs).catch(() => null))?.isDirectory())
      await copyTreeFiles(libs, join(root, 'libraries'), signal)
    // Some installer-generated OptiFine and Forge jars never exist in a Maven repository.
    for (const lib of profile.libraries ?? []) {
      const entry = libraryFiles(libs, [lib])[0]
      if (!entry || entry.download.sha1) continue
      const info = await stat(entry.path).catch(() => null)
      if (!info?.isFile()) continue
      const hash = createHash('sha1')
      for await (const chunk of createReadStream(entry.path)) hash.update(chunk)
      lib.downloads = {
        ...lib.downloads,
        artifact: { path: entry.download.path, url: '', size: info.size, sha1: hash.digest('hex') }
      }
    }
    if (kind === 'neoforge' && id.startsWith(game + '-forge-'))
      profile.id = id.replace(game + '-forge-', game + '-neoforge-')
    await populateLibraries(root, profile.libraries ?? [], progress, signal)
    const generatedJar = join(dir, id + '.jar')
    if ((await stat(generatedJar).catch(() => null))?.isFile()) {
      const dest = join(root, 'versions', profile.id)
      await mkdir(dest, { recursive: true })
      await copyFile(generatedJar, join(dest, profile.id + '.jar'))
      profile.jar = profile.id
    }
    return writeVersion(root, profile, signal)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

export async function installForgeLoader(
  root: string,
  game: string,
  family: 'forge' | 'neoforge',
  build: string,
  progress: Progress,
  signal?: AbortSignal,
  javaPath?: string,
  localJar?: string
): Promise<string> {
  safeId(game)
  if (!localJar) safeId(build)
  await installVersion(root, game, progress, signal)
  if (localJar) {
    const archive = await ZipArchive.open(localJar, 256 * 1024 ** 2)
    try {
      const entry = archive.entries.find((e) => e.name === 'install_profile.json')
      if (!entry) throw new Error('所选文件没有 Forge 安装描述')
      const info = JSON.parse(await archive.readText(entry, 4 * 1024 ** 2, signal))
      if ((info.minecraft ?? info.install?.minecraft) !== game)
        throw new Error('本地安装器与所选游戏版本不匹配')
      const coords = String(info.path ?? info.install?.path ?? '')
      if (
        !(family === 'neoforge'
          ? coords.startsWith('net.neoforged:')
          : coords.startsWith('net.minecraftforge:'))
      )
        throw new Error('安装器与选择的加载器不匹配')
    } finally {
      await archive.close()
    }
    return stagedInstaller(root, game, family, localJar, progress, signal, javaPath)
  }
  const profile = await prismProfile(family, game, build, signal)
  const installer = profile.mavenFiles?.find((f) => f.name.endsWith(':installer'))?.downloads
    ?.artifact
  if (!installer) return legacyLoader(root, game, build, family, profile, progress, signal)
  if (
    !installer.sha1 ||
    !['maven.minecraftforge.net', 'maven.neoforged.net', 'files.minecraftforge.net'].includes(
      new URL(installer.url).hostname
    )
  )
    throw new Error('未取得官方安装器和校验值')
  const jar = join(root, '.fangjing-installers', family + '-' + installer.sha1 + '.jar')
  await obtain({ path: jar, download: installer }, signal)
  return stagedInstaller(root, game, family, jar, progress, signal, javaPath)
}

export async function installLiteLoader(
  root: string,
  game: string,
  build: string,
  progress: Progress,
  signal?: AbortSignal,
  localJar?: string
): Promise<string> {
  const version = localJar ? (await listComponents(game, 'liteloader'))[0]?.id : build
  if (!version) throw new Error('LiteLoader 未发布匹配游戏的构建')
  const profile = await prismProfile('liteloader', game, version, signal)
  await installVersion(root, game, progress, signal)
  const lib = profile.libraries.find((l) => l.name.startsWith('com.mumfrey:liteloader:'))
  if (!lib) throw new Error('LiteLoader 元数据缺少运行库')
  const from = libraryFiles(join(root, 'libraries'), [lib])[0]
  await mkdir(dirname(from.path), { recursive: true })
  const temporary = from.path + '.' + randomUUID() + '.part'
  try {
    if (localJar) {
      if (!basename(localJar).includes(game))
        throw new Error('请选用文件名标明 Minecraft ' + game + ' 的 LiteLoader 运行库')
      await copyFile(localJar, temporary)
    } else {
      // The legacy official repository publishes MD5 in versions.json instead of Maven SHA-1 sidecars.
      const index = await (
        await request('https://dl.liteloader.com/versions/versions.json', signal)
      ).json()
      const group = index.versions?.[game]
      const info = [group?.artefacts, group?.artifacts, group?.snapshots]
        .map((channel) => channel?.['com.mumfrey:liteloader']?.latest)
        .find((entry) => entry?.version === version)
      if (!info || !/^[a-f0-9]{32}$/i.test(info.md5))
        throw new Error('官方源没有提供该 LiteLoader 运行库的校验信息，可选择本地 JAR。')
      const url = 'https://dl.liteloader.com/versions/' + from.download.path
      await obtain({ path: temporary, download: { url } }, signal)
      if (
        (await stat(temporary)).size > 64 * 1024 ** 2 ||
        createHash('md5')
          .update(await readFile(temporary))
          .digest('hex') !== info.md5.toLowerCase()
      )
        throw new Error('LiteLoader 归档校验失败')
    }
    const jar = await ZipArchive.open(temporary, 64 * 1024 ** 2)
    try {
      if (!jar.entries.some((e) => e.name.endsWith('/LiteLoaderTweaker.class')))
        throw new Error('请选择包含 LiteLoaderTweaker 的 LiteLoader 运行库 JAR')
    } finally {
      await jar.close()
    }
    signal?.throwIfAborted()
    await rename(temporary, from.path)
    lib.downloads = { artifact: { ...from.download, url: '' } }
  } finally {
    await rm(temporary, { force: true })
  }
  return legacyLoader(root, game, version, 'liteloader', profile, progress, signal)
}

export async function resolveOptiFine(
  game: string,
  build: string,
  targetDir: string,
  signal?: AbortSignal,
  localJar?: string
): Promise<string> {
  const candidates = localJar ? [] : await optifineBuilds(game, signal)
  const jar = localJar
    ? basename(localJar)
    : candidates.find((b) =>
        [b.id, b.label, b.label.replace(/^HD_U_/, ''), b.id.replace(/\.jar$/, '')].includes(build)
      )?.id
  if (
    !jar ||
    !jar.replace(/^preview_/, '').startsWith('OptiFine_' + safeId(game) + '_') ||
    !/\.jar$/i.test(jar)
  )
    throw new Error('没有与游戏匹配的 OptiFine 安装文件')
  await mkdir(targetDir, { recursive: true })
  const target = join(targetDir, safeId(jar))
  if (localJar) await copyFile(localJar, target)
  else {
    const page = await (
      await request('https://optifine.net/adloadx?f=' + encodeURIComponent(jar), signal)
    ).text()
    const link = page.match(
      /(?:href\s*=\s*['"])(?:https?:\/\/optifine\.net\/)?\/?(downloadx\?f=[^"'<>]+)/i
    )?.[1]
    if (!link) throw new Error('官方镜像未提供直接下载。可选择从 OptiFine 官网取得的安装器 JAR。')
    await obtain(
      { path: target, download: { url: 'https://optifine.net/' + link.replaceAll('&amp;', '&') } },
      signal
    )
  }
  const archive = await ZipArchive.open(target, 256 * 1024 ** 2)
  try {
    if (
      !archive.entries.some(
        (e) => e.name === 'optifine/Installer.class' || e.name === 'optifine/OptiFineTweaker.class'
      )
    )
      throw new Error('所选文件不是有效的 OptiFine JAR')
  } finally {
    await archive.close()
  }
  return target
}

export async function installOptiFineProfile(
  root: string,
  game: string,
  build: string,
  progress: Progress,
  signal?: AbortSignal,
  javaPath?: string,
  localJar?: string
): Promise<string> {
  await installVersion(root, game, progress, signal)
  const jar = await resolveOptiFine(
    game,
    build,
    join(root, '.fangjing-installers'),
    signal,
    localJar
  )
  const minor = /^1\.(\d+)(?:\.|$)/.exec(game)
  if (minor && Number(minor[1]) < 14) {
    const version = basename(jar)
      .replace(/^(preview_)?OptiFine_/, '')
      .replace(/\.jar$/i, '')
    const path = 'optifine/OptiFine/' + version + '/OptiFine-' + version + '.jar'
    const file = fileUnder(join(root, 'libraries'), path)
    await mkdir(dirname(file), { recursive: true })
    await copyFile(jar, file)
    const base: Version = JSON.parse(
      await readFile(join(root, 'versions', game, game + '.json'), 'utf8')
    )
    const libraries: NonNullable<Version['libraries']> = [
      { name: 'optifine:OptiFine:' + version, downloads: { artifact: { path, url: '' } } },
      { name: 'net.minecraft:launchwrapper:1.12' }
    ]
    await populateLibraries(root, libraries, progress, signal)
    return writeVersion(
      root,
      {
        id: game + '-OptiFine-' + version,
        mainClass: 'net.minecraft.launchwrapper.Launch',
        inheritsFrom: game,
        jar: game,
        libraries,
        ...(base.minecraftArguments
          ? {
              minecraftArguments: base.minecraftArguments + ' --tweakClass optifine.OptiFineTweaker'
            }
          : { arguments: { game: ['--tweakClass', 'optifine.OptiFineTweaker'] } })
      },
      signal
    )
  }
  return stagedInstaller(root, game, 'optifine', jar, progress, signal, javaPath)
}

export async function combineLiteLoader(
  root: string,
  parentId: string,
  liteId: string,
  signal?: AbortSignal
): Promise<string> {
  const parent = await localVersion(root, safeId(parentId), new Set(['']))
  const lite: Version = JSON.parse(
    await readFile(join(root, 'versions', safeId(liteId), liteId + '.json'), 'utf8')
  )
  const tweaks =
    lite.minecraftArguments?.match(/--tweakClass\s+([^\s]+LiteLoaderTweaker)/)?.[1] ??
    lite.arguments?.game?.find(
      (a): a is string => typeof a === 'string' && a.endsWith('LiteLoaderTweaker')
    )
  if (!tweaks) throw new Error('LiteLoader 缺少与此加载器组合所需的启动参数')
  const key = (name: string): string => name.split(':').slice(0, 2).join(':')
  const present = new Set(parent.libraries?.map((lib) => key(lib.name)))
  return writeVersion(
    root,
    {
      id: parentId + '-LiteLoader',
      inheritsFrom: parentId,
      jar: parent.jar ?? parentId,
      mainClass: parent.mainClass,
      libraries: lite.libraries?.filter((lib) => !present.has(key(lib.name))),
      ...(parent.minecraftArguments
        ? { minecraftArguments: parent.minecraftArguments + ' --tweakClass ' + tweaks }
        : { arguments: { game: ['--tweakClass', tweaks] } })
    },
    signal
  )
}
