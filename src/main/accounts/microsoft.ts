import { app, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { renameSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { MicrosoftLoginStage } from '../../shared/launcher'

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
    switch (Number(body.XErr)) {
      case 2148916233:
        throw new Error('此微软账户还没有 Xbox 档案。请先登录 xbox.com 创建档案，再回来登录。')
      case 2148916235:
        throw new Error('Xbox 服务在此账户所在的国家或地区不可用。')
      case 2148916238:
        throw new Error('此账户需要家庭组织者在微软家庭设置中允许使用 Xbox 服务。')
    }
    if (url.endsWith('/minecraft/profile') && response.status === 404)
      throw new Error('此账户还没有 Java 版角色，请先在 Minecraft 官方启动器中创建角色。')
    if (body.error === 'invalid_client' || body.error === 'unauthorized_client')
      throw new Error('微软未接受此应用。请检查应用客户端 ID，并确认已启用公共客户端设备代码登录。')
    if (body.error === 'invalid_grant' || body.error === 'interaction_required') {
      throw new Error('微软授权已失效。请在微软账户列表中选择「添加新账户」，重新完成网页授权。')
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
  signal: AbortSignal,
  onStage?: (stage: MicrosoftLoginStage) => void
): Promise<Credentials> {
  if (!tokens.access_token || !tokens.refresh_token)
    throw new Error('微软授权缺少必要权限，请重新登录。')
  onStage?.('xbox')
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
  onStage?.('minecraft')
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
  onStage?.('license')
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
  onStage?.('profile')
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
let accounts: Credentials[] = []
export function microsoftAccounts(): { name: string; uuid: string }[] {
  return accounts.map((a) => ({ name: a.username, uuid: a.uuid }))
}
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

export function canStore(): boolean {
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

async function writeAccounts(
  list: Credentials[],
  selected: Credentials | null,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted()
  if (!canStore()) throw Error('系统安全存储不可用，请启用钥匙串。')
  if (!list.length) {
    await rm(vault(), { force: true })
  } else {
    const temp = vault() + '.' + randomUUID() + '.new'
    try {
      await writeFile(
        temp,
        safeStorage.encryptString(JSON.stringify({ accounts: list, selected: selected?.uuid })),
        { mode: 0o600, flag: 'wx', signal }
      )
      signal?.throwIfAborted()
      renameSync(temp, vault())
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
  }
  accounts = list
  account = selected
  storageError = null
}
function sameUuid(a: string, b: string): boolean {
  return a.replaceAll('-', '').toLowerCase() === b.replaceAll('-', '').toLowerCase()
}
function save(value: Credentials, signal: AbortSignal): Promise<void> {
  return ordered(() =>
    writeAccounts([...accounts.filter((a) => !sameUuid(a.uuid, value.uuid)), value], value, signal)
  )
}
export function restoreAccount(): Promise<string | null> {
  const atStart = revision
  return ordered(async () => {
    try {
      const data = await readFile(vault())
      if (!canStore()) throw Error('系统安全存储不可用')
      const saved = JSON.parse(safeStorage.decryptString(data))
      const list: Credentials[] = Array.isArray(saved.accounts) ? saved.accounts : [saved]
      if (!list.every(validCredentials)) throw Error('账户数据无效')
      if (atStart === revision) {
        accounts = list
        account =
          list.find(
            (a) => typeof saved.selected === 'string' && sameUuid(a.uuid, saved.selected)
          ) ??
          list[0] ??
          null
        if (!Array.isArray(saved.accounts)) await writeAccounts(list, account)
        storageError = null
      }
    } catch (e) {
      if (atStart === revision) {
        accounts = []
        account = null
        storageError =
          (e as NodeJS.ErrnoException).code === 'ENOENT'
            ? null
            : new Error('无法读取微软账户，请解锁系统钥匙串并重启，或退出后重新登录。', {
                cause: e
              })
      }
    }
    return account?.username ?? (storageError ? '需要重新登录' : null)
  })
}
export function selectMsAccount(
  uuid: string,
  onStage: (stage: MicrosoftLoginStage) => void
): Promise<string | null> {
  return interactiveLogin(async (signal) => {
    await storageQueue
    signal.throwIfAborted()
    const selected = accounts.find((a) => a.uuid === uuid)
    if (!selected) throw Error('未找到微软账户。')
    if (selected.expires <= Date.now()) {
      const updated = await renew(selected, signal, onStage)
      return updated.username
    }
    await ordered(() => writeAccounts(accounts, selected, signal))
    return selected.username
  })
}
export async function logout(uuid?: string): Promise<string | null> {
  revision++
  cancelAuth()
  return ordered(async () => {
    const list = accounts.filter((a) => a.uuid !== (uuid ?? account?.uuid)),
      next = list.find((a) => a.uuid === account?.uuid) ?? list[0] ?? null
    if (storageError && !accounts.length) {
      await rm(vault(), { force: true })
      storageError = null
    } else await writeAccounts(list, next)
    return next?.username ?? null
  })
}

async function renew(
  value: Credentials,
  signal: AbortSignal,
  onStage?: (stage: MicrosoftLoginStage) => void
): Promise<Credentials> {
  onStage?.('refresh')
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
    signal,
    onStage
  )
  if (!sameUuid(updated.uuid, value.uuid))
    throw new Error('微软返回的角色与当前账户不匹配，请重新登录。')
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
  cancelSignIn()
  refresh?.controller.abort(new Error('微软账户状态已改变，请重新启动游戏。'))
}

export function cancelSignIn(): void {
  pending?.abort(new Error('已取消微软登录。'))
}

async function interactiveLogin(
  action: (signal: AbortSignal) => Promise<string>
): Promise<string | null> {
  if (pending) throw new Error('已有登录请求正在进行。')
  if (!canStore()) throw new Error('系统安全存储不可用，请启用系统钥匙串后重试。')
  revision++
  refresh?.controller.abort(new Error('微软登录状态已改变。'))
  const controller = new AbortController()
  pending = controller
  const signal = controller.signal
  try {
    return await action(signal)
  } catch (error) {
    if (signal.aborted) return null
    if (error instanceof TypeError && error.message === 'fetch failed')
      throw new Error('无法连接到登录服务，请检查网络连接后重试。', { cause: error })
    if (error instanceof Error && error.name === 'TimeoutError')
      throw new Error('连接登录服务超时，请稍后重试。', { cause: error })
    throw error
  } finally {
    if (pending === controller) pending = undefined
  }
}

export async function signIn(
  clientId: string,
  show: (p: { code: string; url: string; expiresAt: number }) => void,
  onStage: (stage: MicrosoftLoginStage) => void
): Promise<string | null> {
  if (!clientIdPattern.test(clientId)) throw new Error('请填写有效的微软应用客户端 ID。')
  return interactiveLogin(async (signal) => {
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
      typeof device.user_code !== 'string' ||
      !device.user_code.trim() ||
      !device.device_code ||
      typeof device.verification_uri !== 'string' ||
      !device.verification_uri ||
      !Number.isFinite(device.expires_in) ||
      device.expires_in <= 0
    )
      throw new Error('微软未返回有效的设备代码。')
    const end = Date.now() + device.expires_in * 1000
    show({ code: device.user_code, url: device.verification_uri, expiresAt: end })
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
      signal.throwIfAborted()
      const cred = await redeem(clientId, tokens, signal, onStage)
      await save(cred, signal)
      return cred.username
    }
    throw new Error('设备代码已过期，请重新登录。')
  })
}
