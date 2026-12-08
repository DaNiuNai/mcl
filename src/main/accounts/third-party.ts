import { app, dialog, safeStorage, type BrowserWindow } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { renameSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import type { ThirdIdentity } from '../../shared/desktop'
import { canStore } from './microsoft'
interface Session extends ThirdIdentity {
  accessToken: string
  clientToken: string
}
interface Profile {
  name: string
  id: string
}
interface Reply {
  accessToken: string
  clientToken: string
  selectedProfile?: Profile
  availableProfiles?: Profile[]
}
const vault = (): string => join(app.getPath('userData'), 'third-account.bin')
let session: Session | null = null
let revision = 0
let writes: Promise<void> = Promise.resolve()
function ordered(action: () => Promise<void>): Promise<void> {
  const result = writes.then(action)
  writes = result.catch(() => {})
  return result
}
function visible(s: Session): ThirdIdentity {
  return { name: s.name, uuid: s.uuid, server: s.server, provider: s.provider }
}
function serverBase(provider: ThirdIdentity['provider'], raw: string): string {
  if (provider === 'nide') {
    if (!/^[\da-f]{32}$/i.test(raw)) throw Error('统一通行证服务器 ID 需为 32 位十六进制数')
    return 'https://auth.mc-user.com:233/' + raw
  }
  if (provider !== 'authlib') throw Error('未知认证方式')
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw Error('请使用有效的 HTTPS 认证服务器地址。')
  return url.href.replace(/\/$/, '')
}
async function request(base: string, action: string, body: unknown): Promise<Response> {
  return fetch(base + '/authserver/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(20000)
  })
}
async function reply(res: Response): Promise<Reply> {
  if (!res.ok)
    throw Error('认证服务器拒绝请求（HTTP ' + res.status + '），请核对账号、密码或重新登录。')
  const data = (await res.json()) as Reply
  if (
    typeof data.accessToken !== 'string' ||
    !data.accessToken ||
    typeof data.clientToken !== 'string'
  )
    throw Error('认证服务未返回完整凭据。')
  return data
}
function validSession(s: Session): boolean {
  return (
    !!s &&
    typeof s.name === 'string' &&
    s.name.length > 0 &&
    s.name.length <= 16 &&
    s.name === s.name.trim() &&
    !/[\p{Cc}\p{Cf}]/u.test(s.name) &&
    /^[a-f0-9]{32}$/i.test(s.uuid) &&
    typeof s.accessToken === 'string' &&
    !!s.accessToken &&
    typeof s.clientToken === 'string' &&
    !!s.clientToken &&
    !!serverBase(s.provider, s.server)
  )
}
function save(s: Session, expected: number): Promise<void> {
  return ordered(async () => {
    if (!canStore()) throw Error('请先启用系统安全存储。')
    const temp = vault() + '.' + randomUUID()
    try {
      await writeFile(temp, safeStorage.encryptString(JSON.stringify(s)), {
        mode: 0o600,
        flag: 'wx'
      })
      if (expected !== revision) throw Error('账户已切换，请重试')
      renameSync(temp, vault())
      session = s
    } finally {
      await rm(temp, { force: true })
    }
  })
}
export async function restoreThird(): Promise<ThirdIdentity | null> {
  const at = revision
  try {
    if (!canStore()) return null
    const data = JSON.parse(safeStorage.decryptString(await readFile(vault()))) as Session
    if (!validSession(data)) return null
    if (revision === at) session = data
    return session ? visible(session) : null
  } catch {
    if (revision === at) session = null
    return null
  }
}
export async function forgetThird(): Promise<void> {
  revision++
  session = null
  await ordered(() => rm(vault(), { force: true }))
}
export async function loginThird(
  win: BrowserWindow,
  provider: ThirdIdentity['provider'],
  server: string,
  user: string,
  password: string
): Promise<ThirdIdentity> {
  if (!user?.trim() || !password) throw Error('请填写此认证服务器的账户和密码。')
  if (!canStore()) throw Error('请启用系统安全存储。')
  const base = serverBase(provider, server.trim())
  const at = ++revision
  let auth = await reply(
    await request(base, 'authenticate', {
      agent: { name: 'Minecraft', version: 1 },
      username: user.trim(),
      password,
      clientToken: randomUUID().replaceAll('-', ''),
      requestUser: true
    })
  )
  if (!auth.selectedProfile && auth.availableProfiles?.length) {
    const profiles = auth.availableProfiles
    const picked =
      profiles.length === 1
        ? 0
        : (
            await dialog.showMessageBox(win, {
              message: '选择游戏角色',
              buttons: [...profiles.map((p) => p.name), '取消'],
              cancelId: profiles.length
            })
          ).response
    if (!profiles[picked]) throw Error('已取消角色选择')
    auth = await reply(
      await request(base, 'refresh', {
        accessToken: auth.accessToken,
        clientToken: auth.clientToken,
        selectedProfile: profiles[picked]
      })
    )
  }
  const profile = auth.selectedProfile
  if (!profile || !/^[a-f0-9]{32}$/i.test(profile.id))
    throw Error('请先在认证服务器上创建游戏角色。')
  const s = {
    name: profile.name,
    uuid: profile.id,
    provider,
    server: provider === 'nide' ? server.trim() : base,
    accessToken: auth.accessToken,
    clientToken: auth.clientToken
  }
  if (!validSession(s)) throw Error('认证服务返回了无效角色。')
  await save(s, at)
  return visible(s)
}
async function agentJar(s: Session, base: string): Promise<string> {
  const nide = s.provider === 'nide'
  const meta = await fetch(
    nide ? base : 'https://authlib-injector.yushi.moe/artifact/latest.json',
    { signal: AbortSignal.timeout(15000) }
  )
  if (!meta.ok) throw Error('无法获取认证组件的官方校验信息')
  const info = await meta.json()
  const hash = String(nide ? info.jarHash : info.checksums?.sha256).toLowerCase()
  const algo = ({ 32: 'md5', 40: 'sha1', 64: 'sha256', 128: 'sha512' } as Record<number, string>)[
    hash.length
  ]
  if (!algo || !/^\p{ASCII_Hex_Digit}+$/u.test(hash)) throw Error('认证组件校验值无效')
  const dir = join(app.getPath('userData'), 'auth-agents'),
    file = join(dir, hash + '.jar')
  try {
    if (
      createHash(algo)
        .update(await readFile(file))
        .digest('hex') === hash
    )
      return file
  } catch {
    /* cache miss */
  }
  const url = new URL(nide ? 'https://login.mc-user.com:233/index/jar' : info.download_url)
  if (url.protocol !== 'https:') throw Error('认证组件需要安全的下载地址。')
  const res = await fetch(url, { signal: AbortSignal.timeout(45000) })
  if (!res.ok) throw Error('认证组件下载失败')
  const bytes = Buffer.from(await res.arrayBuffer())
  if (createHash(algo).update(bytes).digest('hex') !== hash) throw Error('认证组件校验失败')
  await mkdir(dir, { recursive: true })
  const temp = file + '.' + randomUUID()
  try {
    await writeFile(temp, bytes)
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true })
  }
  return file
}
export async function thirdForLaunch(): Promise<{
  account: { username: string; uuid: string; accessToken: string; userType: string }
  jvm: string[]
}> {
  const at = revision
  const s = session
  if (!s) throw Error('请先登录实例对应的第三方账户。')
  const base = serverBase(s.provider, s.server),
    tokens = { accessToken: s.accessToken, clientToken: s.clientToken }
  const validated = await request(base, 'validate', tokens)
  if (!validated.ok) {
    if (validated.status !== 403 && validated.status !== 401)
      throw Error('无法连接认证服务器：HTTP ' + validated.status)
    const newSession = await reply(await request(base, 'refresh', tokens))
    if (newSession.selectedProfile && newSession.selectedProfile.id !== s.uuid)
      throw Error('账户角色已变化，请重新登录')
    if (session !== s) throw Error('账户已切换，请重试')
    await save(
      { ...s, accessToken: newSession.accessToken, clientToken: newSession.clientToken },
      at
    )
  }
  const file = await agentJar(s, base)
  if (at !== revision || !session || session.uuid !== s.uuid || session.server !== s.server)
    throw Error('账户已切换，请重试')
  return {
    account: {
      username: s.name,
      uuid: s.uuid,
      accessToken: session.accessToken,
      userType: 'mojang'
    },
    jvm: [
      ...(s.provider === 'authlib' ? ['-Dauthlibinjector.side=client'] : []),
      '-javaagent:' + file + '=' + (s.provider === 'nide' ? s.server : base)
    ]
  }
}

export function currentThirdIdentity(): ThirdIdentity | null {
  return session ? visible(session) : null
}

export async function publicThirdSkin(): Promise<{
  url: string
  model: 'classic' | 'slim'
  identity: ThirdIdentity
} | null> {
  const s = session
  if (!s) throw Error('请先登录第三方账户。')
  const base = serverBase(s.provider, s.server)
  const response = await fetch(base + '/sessionserver/session/minecraft/profile/' + s.uuid, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000)
  })
  if (response.status === 204 || response.status === 404) return null
  if (!response.ok) throw Error('无法获取第三方角色档案：HTTP ' + response.status)
  const profile = await response.json()
  const data = profile.properties?.find((p: { name: string }) => p.name === 'textures')?.value
  if (!data) return null
  const skin = JSON.parse(Buffer.from(data, 'base64').toString('utf8')).textures?.SKIN
  if (!skin?.url) return null
  const url = new URL(skin.url),
    host = new URL(base).hostname
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw Error('第三方皮肤地址无效。')
  if (
    url.hostname !== host &&
    url.hostname !== 'textures.minecraft.net' &&
    !(s.provider === 'nide' && /(^|\.)mc-user\.com$/i.test(url.hostname))
  ) {
    const meta = await fetch(base, { redirect: 'error', signal: AbortSignal.timeout(15000) })
    const domains = meta.ok ? (await meta.json()).skinDomains : undefined
    if (
      !Array.isArray(domains) ||
      !domains.some(
        (domain: unknown) =>
          typeof domain === 'string' &&
          domain.length > 1 &&
          (domain.startsWith('.') ? url.hostname.endsWith(domain) : url.hostname === domain)
      )
    )
      throw Error('认证服务器未声明此皮肤域名。')
  }
  url.protocol = 'https:'
  if (s !== session) throw Error('账户已切换，请重试。')
  return {
    url: url.href,
    model: skin.metadata?.model === 'slim' ? 'slim' : 'classic',
    identity: visible(s)
  }
}
