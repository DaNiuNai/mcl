import { app, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { renameSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const oauth = 'https://login.microsoftonline.com/consumers/oauth2/v2.0'
const clientIdPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const uuidPattern = /^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i
const namePattern = /^[A-Za-z0-9_]{1,16}$/
type Params = Record<string, string>

interface Credentials {
  clientId: string
  refresh: string
  username: string
  uuid: string
  accessToken: string
  xuid?: string
  expires: number
}
interface OAuthResult {
  access_token?: string
  refresh_token?: string
  error?: string
  error_description?: string
}

async function request<T>(url: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(30000)
  const response = await fetch(url, {
    ...init,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  })
  const body = await response.json()
  if (!response.ok) {
    if (body.error === 'invalid_grant' || body.error === 'interaction_required') {
      throw new Error('微软授权已失效，请退出微软账户后重新登录。')
    }
    throw new Error(
      body.error_description ||
        body.errorMessage ||
        body.Message ||
        body.error ||
        `登录服务返回 HTTP ${response.status}`
    )
  }
  return body as T
}

function post<T>(url: string, data: unknown, signal?: AbortSignal): Promise<T> {
  return request<T>(
    url,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) },
    signal
  )
}

async function redeem(
  clientId: string,
  tokens: OAuthResult,
  signal?: AbortSignal
): Promise<Credentials> {
  if (!tokens.access_token || !tokens.refresh_token)
    throw new Error('微软授权缺少必要权限，请重新登录。')
  const xbox = await post<{ Token: string }>(
    'https://user.auth.xboxlive.com/user/authenticate',
    {
      Properties: {
        AuthMethod: 'RPS',
        SiteName: 'user.auth.xboxlive.com',
        RpsTicket: 'd=' + tokens.access_token
      },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT'
    },
    signal
  )
  const xsts = await post<{
    Token: string
    DisplayClaims: { xui: { uhs: string; xid?: string }[] }
  }>(
    'https://xsts.auth.xboxlive.com/xsts/authorize',
    {
      Properties: { SandboxId: 'RETAIL', UserTokens: [xbox.Token] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT'
    },
    signal
  )
  const xboxUser = xsts.DisplayClaims?.xui?.[0]
  if (!xsts.Token || !xboxUser?.uhs) throw new Error('Xbox 未返回有效的账户授权。')
  const game = await post<{ access_token: string; expires_in: number }>(
    'https://api.minecraftservices.com/authentication/login_with_xbox',
    {
      identityToken: `XBL3.0 x=${xboxUser.uhs};${xsts.Token}`
    },
    signal
  )
  if (!game.access_token || !Number.isFinite(game.expires_in) || game.expires_in <= 0)
    throw new Error('Minecraft 服务未返回有效的登录凭据。')
  const options = { headers: { Authorization: 'Bearer ' + game.access_token } }
  const license = await request<{ items: { name: string }[] }>(
    'https://api.minecraftservices.com/entitlements/mcstore',
    options,
    signal
  )
  if (
    !license.items?.some((item) =>
      [
        'product_minecraft',
        'game_minecraft',
        'product_game_pass_pc',
        'product_game_pass_ultimate'
      ].includes(item.name)
    )
  )
    throw new Error('此账户尚未获得 Minecraft Java 版游戏授权。')
  const profile = await request<{ id: string; name: string }>(
    'https://api.minecraftservices.com/minecraft/profile',
    options,
    signal
  )
  if (!namePattern.test(profile.name ?? '') || !uuidPattern.test(profile.id ?? ''))
    throw new Error('未取得有效的 Minecraft Java 版档案，请先在官方启动器中创建角色。')
  return {
    clientId,
    refresh: tokens.refresh_token,
    uuid: profile.id,
    username: profile.name,
    accessToken: game.access_token,
    xuid: xboxUser.xid,
    expires: Date.now() + (game.expires_in - 120) * 1000
  }
}

const vault = (): string => join(app.getPath('userData'), 'microsoft.bin')
let account: Credentials | null = null
let pending: AbortController | undefined
let refresh: { controller: AbortController; result: Promise<Credentials> } | undefined
let storageError: Error | null = null
let revision = 0
let storageQueue: Promise<void> = Promise.resolve()

function ordered<T>(action: () => Promise<T>): Promise<T> {
  const result = storageQueue.then(action)
  storageQueue = result.then(
    () => undefined,
    () => undefined
  )
  return result
}

function canStore(): boolean {
  return (
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  )
}

function validCredentials(value: Credentials): boolean {
  return Boolean(
    value &&
    clientIdPattern.test(value.clientId) &&
    namePattern.test(value.username ?? '') &&
    uuidPattern.test(value.uuid) &&
    typeof value.refresh === 'string' &&
    value.refresh &&
    typeof value.accessToken === 'string' &&
    value.accessToken &&
    Number.isFinite(value.expires)
  )
}

function save(value: Credentials, signal: AbortSignal): Promise<void> {
  return ordered(async () => {
    signal.throwIfAborted()
    if (!canStore()) throw new Error('系统安全存储不可用，请启用系统钥匙串后重试。')
    const temp = vault() + '.' + randomUUID() + '.new'
    try {
      await writeFile(temp, safeStorage.encryptString(JSON.stringify(value)), {
        mode: 0o600,
        flag: 'wx',
        signal
      })
      signal.throwIfAborted()
      // Publish the encrypted file and in-memory identity in the same event-loop turn.
      renameSync(temp, vault())
      account = value
      storageError = null
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
  })
}

export function restoreAccount(): Promise<string | null> {
  const atStart = revision
  return ordered(async () => {
    let value: Credentials | null
    let issue: Error | null = null
    try {
      const data = await readFile(vault())
      if (!canStore()) throw new Error('系统安全存储不可用。')
      value = JSON.parse(safeStorage.decryptString(data)) as Credentials
      if (!validCredentials(value)) throw new Error('已保存的账户数据无效。')
    } catch (error) {
      value = null
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        issue = new Error(
          '无法读取已保存的微软凭据，请解锁系统钥匙串并重启，或退出账户后重新登录。',
          { cause: error }
        )
    }
    if (atStart === revision) {
      account = value
      storageError = issue
    }
    return account?.username ?? (storageError ? '需要重新登录' : null)
  })
}

export async function logout(): Promise<void> {
  revision++
  cancelAuth()
  account = null
  storageError = null
  await ordered(async () => {
    await rm(vault(), { force: true })
    // Earlier versions used a fixed temporary name that could survive cancellation.
    await rm(vault() + '.new', { force: true })
  })
}

async function renew(value: Credentials, signal: AbortSignal): Promise<Credentials> {
  const tokens = await request<OAuthResult>(
    oauth + '/token',
    {
      method: 'POST',
      body: new URLSearchParams({
        client_id: value.clientId,
        grant_type: 'refresh_token',
        refresh_token: value.refresh
      })
    },
    signal
  )
  const updated = await redeem(
    value.clientId,
    { ...tokens, refresh_token: tokens.refresh_token ?? value.refresh },
    signal
  )
  await save(updated, signal)
  signal.throwIfAborted()
  return updated
}

export async function gameAccount(requireSignedIn = false): Promise<Credentials | null> {
  if (storageError) throw storageError
  if (pending) throw new Error('微软登录正在进行，请完成或取消授权。')
  if (!account) {
    if (requireSignedIn) throw new Error('微软账户已退出，请重新选择账户后启动。')
    return null
  }
  if (account.expires > Date.now()) return account
  if (!refresh || refresh.controller.signal.aborted) {
    const controller = new AbortController()
    const result = renew(account, controller.signal).finally(() => {
      if (refresh?.controller === controller) refresh = undefined
    })
    refresh = { controller, result }
  }
  return refresh.result
}

export function cancelAuth(): void {
  pending?.abort(new Error('已取消微软登录。'))
  refresh?.controller.abort(new Error('微软账户状态已改变，请重新启动游戏。'))
}

export async function signIn(
  clientId: string,
  show: (p: { code: string; url: string }) => void
): Promise<string> {
  if (pending) throw new Error('已有登录请求正在进行。')
  if (!clientIdPattern.test(clientId)) throw new Error('请填写有效的微软应用客户端 ID。')
  if (!canStore()) throw new Error('系统安全存储不可用，请启用系统钥匙串后重试。')
  revision++
  refresh?.controller.abort(new Error('微软登录状态已改变。'))
  const controller = new AbortController()
  pending = controller
  const signal = controller.signal
  try {
    const device = await request<{
      user_code: string
      device_code: string
      verification_uri: string
      interval: number
      expires_in: number
    }>(
      oauth + '/devicecode',
      {
        method: 'POST',
        body: new URLSearchParams({ client_id: clientId, scope: 'XboxLive.signin offline_access' })
      },
      signal
    )
    signal.throwIfAborted()
    if (
      !device.user_code ||
      !device.device_code ||
      !device.verification_uri ||
      !Number.isFinite(device.expires_in)
    )
      throw new Error('微软未返回有效的设备代码。')
    show({ code: device.user_code, url: device.verification_uri })
    const end = Date.now() + device.expires_in * 1000
    let interval = Math.max(device.interval || 5, 1) * 1000
    while (Date.now() < end) {
      await delay(Math.min(interval, end - Date.now()), undefined, { signal })
      if (Date.now() >= end) break
      const params: Params = {
        client_id: clientId,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: device.device_code
      }
      const response = await fetch(oauth + '/token', {
        method: 'POST',
        body: new URLSearchParams(params),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)])
      })
      const tokens = (await response.json()) as OAuthResult
      if (tokens.error === 'authorization_pending') continue
      if (tokens.error === 'slow_down') {
        interval += 5000
        continue
      }
      if (tokens.error === 'authorization_declined' || tokens.error === 'access_denied')
        throw new Error('微软授权已被拒绝。')
      if (tokens.error === 'expired_token') throw new Error('设备代码已过期，请重新登录。')
      if (!response.ok || tokens.error)
        throw new Error(tokens.error_description || '微软授权未完成。')
      const cred = await redeem(clientId, tokens, signal)
      await save(cred, signal)
      signal.throwIfAborted()
      return cred.username
    }
    throw new Error('设备代码已过期，请重新登录。')
  } catch (error) {
    signal.throwIfAborted()
    throw error
  } finally {
    if (pending === controller) pending = undefined
  }
}
