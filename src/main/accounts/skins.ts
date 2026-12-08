import { app, dialog, nativeImage, type BrowserWindow } from 'electron'
import { readFile, writeFile, rename, rm, mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { currentThirdIdentity, publicThirdSkin } from './third-party'
import type { ThirdIdentity } from '../../shared/desktop'
import { createHash, randomUUID } from 'node:crypto'
import { gameAccount } from './microsoft'
import { defaultSkin, fitSkin } from './skin-format'
import { saveJson } from '../desktop/content'
import { localVersion, safeId } from '../game/metadata'
import { ZipArchive } from '../archives/zip-reader'
import { writeZip } from '../archives/zip-writer'
import type { SkinModel, SkinProfile } from '../../shared/desktop'
export type OfflineSkin = 'default' | 'custom' | 'player' | 'steve' | 'alex'
interface Config {
  kind: OfflineSkin
  name?: string
  image?: string
  model?: SkinModel
}
const folder = (): string => join(app.getPath('userData'), 'skins')
async function config(): Promise<Config> {
  try {
    return JSON.parse(await readFile(join(folder(), 'offline.json'), 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'default' }
    throw e
  }
}
async function checkedPng(bytes: Buffer): Promise<Buffer> {
  if (
    bytes.length < 24 ||
    bytes.length > 4 * 1024 * 1024 ||
    bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
    bytes.readUInt32BE(16) !== 64 ||
    ![32, 64].includes(bytes.readUInt32BE(20)) ||
    nativeImage.createFromBuffer(bytes).isEmpty()
  )
    throw Error('皮肤需为 64×32 或 64×64 的 PNG 文件。')
  return bytes
}
async function pickPng(win: BrowserWindow): Promise<Buffer | null> {
  const r = await dialog.showOpenDialog(win, {
    title: '选择皮肤',
    filters: [{ name: 'Minecraft 皮肤', extensions: ['png'] }],
    properties: ['openFile']
  })
  if (!r.filePaths[0]) return null
  if ((await stat(r.filePaths[0])).size > 4 * 1024 * 1024) throw Error('皮肤文件过大')
  return checkedPng(await readFile(r.filePaths[0]))
}
async function texture(url: string, third = false): Promise<Buffer> {
  const u = new URL(url)
  if (
    (!third && u.hostname !== 'textures.minecraft.net') ||
    u.username ||
    u.password ||
    (!third && u.port) ||
    !['http:', 'https:'].includes(u.protocol)
  )
    throw Error('皮肤地址无效')
  u.protocol = 'https:'
  const r = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw Error('无法下载皮肤')
  if (!r.body) throw Error('皮肤响应为空')
  const reader = r.body.getReader(),
    chunks: Buffer[] = []
  let size = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > 4 * 1024 ** 2) throw Error('皮肤文件过大')
      chunks.push(Buffer.from(part.value))
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return checkedPng(Buffer.concat(chunks))
}
async function borrowed(name: string): Promise<Buffer> {
  if (!/^[a-z\d_]{1,16}$/i.test(name)) throw Error('请输入正版玩家名。')
  const response = await fetch(
    'https://api.minecraftservices.com/minecraft/profile/lookup/name/' + name,
    { signal: AbortSignal.timeout(15000) }
  )
  if (!response.ok) throw Error('找不到该玩家档案')
  const { id } = await response.json()
  const res = await fetch(
    'https://sessionserver.mojang.com/session/minecraft/profile/' + encodeURIComponent(id),
    { signal: AbortSignal.timeout(15000) }
  )
  if (!res.ok) throw Error('查询皮肤失败')
  const { properties } = await res.json()
  const t = properties.find((x: { name: string }) => x.name === 'textures')
  if (!t) throw Error('该玩家未设置公开皮肤')
  return texture(JSON.parse(Buffer.from(t.value, 'base64').toString('utf8')).textures.SKIN.url)
}
async function credentials(): Promise<{ uuid: string; username: string; accessToken: string }> {
  const a = await gameAccount(true)
  if (!a) throw Error('请先登录微软账户')
  return a
}
async function online(
  account: { uuid: string; accessToken: string },
  path = '',
  init: RequestInit = {}
): Promise<SkinProfile> {
  const current = await credentials()
  if (current.uuid !== account.uuid) throw Error('账户已切换，请重试皮肤操作。')
  const r = await fetch('https://api.minecraftservices.com/minecraft/profile' + path, {
    ...init,
    headers: { ...init.headers, Authorization: 'Bearer ' + current.accessToken },
    redirect: 'error',
    signal: AbortSignal.timeout(20000)
  })
  if (!r.ok) throw Error('Minecraft 档案服务返回 HTTP ' + r.status)
  if (path) {
    await r.body?.cancel()
    return { skins: [], capes: [] }
  }
  const profile = (await r.json()) as SkinProfile
  if (!Array.isArray(profile.skins) || !Array.isArray(profile.capes))
    throw Error('Minecraft 档案格式无效。')
  return profile
}
interface SkinStatus {
  kind: OfflineSkin
  model: SkinModel
  player?: string
  preview: string
  profile?: SkinProfile
}
function thirdCacheFile(identity: ThirdIdentity): string {
  const key = createHash('sha256')
    .update([identity.provider, identity.server, identity.uuid].join('\0'))
    .digest('hex')
  return join(folder(), 'third-' + key + '.png')
}
export async function skinStatus(withOnline: boolean, third = false): Promise<SkinStatus> {
  if (third) {
    const skin = await publicThirdSkin()
    const current = currentThirdIdentity()
    if (!current) throw Error('第三方账户已退出。')
    if (!skin) {
      await rm(thirdCacheFile(current), { force: true })
      return { kind: 'default', model: 'auto', preview: '' }
    }
    const bytes = await texture(skin.url, true)
    await mkdir(folder(), { recursive: true })
    await writeFile(thirdCacheFile(skin.identity), bytes)
    return {
      kind: 'player',
      model: skin.model,
      player: skin.identity.name,
      preview: 'data:image/png;base64,' + bytes.toString('base64')
    }
  }
  const local = await config(),
    account = withOnline ? await credentials() : undefined,
    profile = account ? await online(account) : undefined
  let image = local.image
  if (profile && account) {
    const skin = profile.skins.find((x) => x.state === 'ACTIVE')
    image = skin ? (await texture(skin.url)).toString('base64') : undefined
    await mkdir(folder(), { recursive: true })
    const cached = join(folder(), 'ms-' + account.username + '.png')
    if (image) await writeFile(cached, Buffer.from(image, 'base64'))
    else await rm(cached, { force: true })
  } else if (!image && (local.kind === 'steve' || local.kind === 'alex')) {
    image = await readFile(join(folder(), local.kind + '.png'), 'base64').catch(() => undefined)
  }
  return {
    kind: local.kind,
    player: local.name,
    model: local.model || 'auto',
    preview: image ? 'data:image/png;base64,' + image : '',
    profile
  }
}
export async function changeOffline(
  win: BrowserWindow,
  kind: OfflineSkin | 'model',
  name: string,
  model: SkinModel = 'auto'
): Promise<void> {
  if (!['auto', 'classic', 'slim'].includes(model)) throw Error('无效的离线皮肤模型。')
  if (kind === 'model') {
    await saveJson(join(folder(), 'offline.json'), { ...(await config()), model })
    return
  }
  if (!['default', 'custom', 'player', 'steve', 'alex'].includes(kind))
    throw Error('无效的皮肤类型。')
  let bytes: Buffer | null = null
  if (kind === 'custom') {
    bytes = await pickPng(win)
    if (!bytes) return
  }
  if (kind === 'player') bytes = await borrowed(name)
  await saveJson(join(folder(), 'offline.json'), {
    kind,
    name,
    model,
    image: bytes?.toString('base64')
  })
}
export async function changeOnline(
  win: BrowserWindow,
  action: string,
  value: string
): Promise<void> {
  const account = await credentials()
  if (action === 'upload') {
    if (!['classic', 'slim'].includes(value)) throw Error('无效的皮肤模型。')
    const png = await pickPng(win)
    if (!png) return
    const form = new FormData()
    form.set('variant', value)
    form.set('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'skin.png')
    await online(account, '/skins', { method: 'POST', body: form })
  } else if (action === 'reset') {
    await online(account, '/skins/active', { method: 'DELETE' })
  } else if (action === 'cape') {
    if (value && !/^[a-f\d-]{32,36}$/i.test(value)) throw Error('披风编号无效')
    await online(
      account,
      '/capes/active',
      value
        ? {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ capeId: value })
          }
        : { method: 'DELETE' }
    )
  } else if (action === 'save') {
    const { skins } = await online(account),
      skin = skins.find((x) => x.state === 'ACTIVE')
    if (!skin) throw Error('当前账户未设置皮肤')
    const dest = await dialog.showSaveDialog(win, {
      defaultPath: '玩家皮肤.png',
      filters: [{ name: 'PNG', extensions: ['png'] }]
    })
    if (dest.filePath) await writeFile(dest.filePath, await texture(skin.url))
  } else throw Error('无效的皮肤操作')
}
const packName = 'Fangjing Offline Skin.zip'
export async function applyOfflineSkin(
  root: string,
  id: string,
  dir: string,
  enabled: boolean,
  username?: string
): Promise<string | undefined> {
  const c = enabled ? await config() : ({ kind: 'default' } as Config)
  const options = join(dir, 'options.txt'),
    dest = join(dir, 'resourcepacks', packName)
  const old = await readFile(options, 'utf8').catch((e) => {
    if (e.code === 'ENOENT') return ''
    throw e
  })
  if (c.kind === 'default' && !old.includes(packName)) return
  let version = 1,
    modern = false,
    resultUuid: string | undefined
  if (c.kind !== 'default') {
    const v = await localVersion(root, id)
    if (v.assets === 'pre-1.6' || v.assetIndex?.id === 'pre-1.6') return undefined
    const jar = safeId(v.jar ?? id),
      z = await ZipArchive.open(join(root, 'versions', jar, jar + '.jar'), 512 * 1024 * 1024)
    let bytes: Buffer, targetSkin: string
    try {
      const info = z.entries.find((x) => x.name === 'version.json')
      if (info) {
        const meta = JSON.parse(await z.readText(info, 131072))
        const val = meta.pack_version?.resource ?? meta.pack_version
        version =
          typeof val === 'number' ? val : Number(val?.major ?? (Array.isArray(val) ? val[0] : 1))
      }
      const baseNumber = (jar.match(/^1\.(\d+)(?:[.\s-]|$)/) || v.assets?.match(/^1\.(\d+)/))?.[1]
      const minor = baseNumber ? Number(baseNumber) : undefined
      const recentSkins = z.entries.some((e) =>
        e.name.startsWith('assets/minecraft/textures/entity/player/slim/')
      )
      const legacy =
        minor !== undefined
          ? minor < 8
          : !z.entries.some((e) => e.name.endsWith('/alex.png')) && !recentSkins && !info
      modern =
        minor !== undefined ? minor >= 13 : !!info || Number(v.releaseTime?.slice(0, 4)) >= 2018
      if (!info && minor !== undefined)
        version = minor < 9 ? 1 : minor < 11 ? 2 : minor < 13 ? 3 : 4
      if (!Number.isFinite(version) || version < 1) version = 1
      const identity = defaultSkin(
        username || 'Player',
        legacy ? 'auto' : c.model || 'auto',
        recentSkins
      )
      if (username && !legacy && c.model && c.model !== 'auto') resultUuid = identity.uuid
      targetSkin = legacy ? 'steve.png' : identity.path
      if (c.image) bytes = await checkedPng(Buffer.from(c.image, 'base64'))
      else {
        const key = c.kind === 'alex' ? 'alex' : 'steve',
          name = 'assets/minecraft/textures/entity/'
        const skin =
          z.entries.find(
            (x) =>
              x.name === name + 'player/' + (key === 'alex' ? 'slim' : 'wide') + '/' + key + '.png'
          ) ??
          z.entries.find((x) => x.name === name + key + '.png') ??
          (legacy ? z.entries.find((x) => x.name === name + 'steve.png') : undefined)
        if (!skin) throw Error('该版本未附带所选默认皮肤，请选择 PNG。')
        await mkdir(folder(), { recursive: true })
        const tmp = join(folder(), randomUUID() + '.png')
        try {
          await z.write(skin, tmp, 0o600)
          bytes = await checkedPng(await readFile(tmp))
        } finally {
          await rm(tmp, { force: true })
        }
      }
      if (c.kind === 'steve' || c.kind === 'alex') {
        await mkdir(folder(), { recursive: true })
        await writeFile(join(folder(), c.kind + '.png'), bytes)
      }
      bytes = fitSkin(bytes, legacy)
    } finally {
      await z.close()
    }
    const files = username
      ? [targetSkin]
      : [
          'steve.png',
          'alex.png',
          'char.png',
          ...['wide', 'slim'].flatMap((model) =>
            ['steve', 'alex', 'ari', 'efe', 'kai', 'makena', 'noor', 'sunny', 'zuri'].map(
              (n) => 'player/' + model + '/' + n + '.png'
            )
          )
        ]
    await mkdir(join(dir, 'resourcepacks'), { recursive: true })
    const tmp = dest + '.' + randomUUID()
    try {
      await writeZip(tmp, [
        {
          name: 'pack.mcmeta',
          data: Buffer.from(
            JSON.stringify({
              pack: {
                pack_format: version,
                min_format: [version, 0],
                max_format: [version, 2147483647],
                description: '方境离线皮肤'
              }
            })
          )
        },
        ...files.map((f) => ({ name: 'assets/minecraft/textures/entity/' + f, data: bytes }))
      ])
      await rename(tmp, dest)
    } finally {
      await rm(tmp, { force: true })
    }
  }
  const line = old.match(/^resourcePacks:(.*)$/m)
  let list: string[]
  try {
    list = JSON.parse(line?.[1] ?? '[]')
    if (!Array.isArray(list)) throw Error()
  } catch {
    throw Error('options.txt 的资源包列表无法解析，请检查游戏设置。')
  }
  list = list.filter((x) => x !== packName && x !== 'file/' + packName)
  if (c.kind !== 'default') {
    if (modern && !list.length) list.push('vanilla')
    list.push((modern ? 'file/' : '') + packName)
  }
  const updated = 'resourcePacks:' + JSON.stringify(list)
  const tmp = options + '.' + randomUUID()
  try {
    await writeFile(
      tmp,
      line ? old.replace(line[0], () => updated) : old.trimEnd() + '\n' + updated + '\n'
    )
    await rename(tmp, options)
  } finally {
    await rm(tmp, { force: true })
  }
  if (c.kind === 'default') await rm(dest, { force: true })
  return resultUuid
}

export async function skinAvatar(ms: string | null, third: boolean): Promise<string> {
  try {
    const identity = third ? currentThirdIdentity() : null
    const cache = identity
      ? thirdCacheFile(identity)
      : ms
        ? join(folder(), 'ms-' + safeId(ms) + '.png')
        : undefined
    let bytes: Buffer | undefined
    if (cache) {
      bytes = await readFile(cache).catch(() => undefined)
      if (!bytes) {
        const data = await skinStatus(!!ms, third)
        if (data.preview) bytes = Buffer.from(data.preview.split(',')[1], 'base64')
      }
    } else if (!third) {
      const local = await config()
      bytes =
        local.kind === 'steve' || local.kind === 'alex'
          ? await readFile(join(folder(), local.kind + '.png'))
          : Buffer.from(local.image || '', 'base64')
    }
    if (!bytes?.length) return ''
    return nativeImage.createFromBuffer(bytes).crop({ x: 8, y: 8, width: 8, height: 8 }).toDataURL()
  } catch {
    return ''
  }
}
