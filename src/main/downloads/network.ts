import { AsyncLocalStorage } from 'node:async_hooks'
import { setTimeout as pause } from 'node:timers/promises'
import { networkDefaults, type NetworkConfig } from '../../shared/desktop'
let settings = networkDefaults
export const meter = new AsyncLocalStorage<{ bytes: number; workers: number }>()
export function setNetwork(value: NetworkConfig): void {
  if (
    !['auto', 'official', 'mirror'].includes(value.source) ||
    !Number.isInteger(value.threads) ||
    value.threads < 1 ||
    value.threads > 64 ||
    !Number.isInteger(value.limitKiB) ||
    value.limitKiB < 0 ||
    value.limitKiB > 1048576
  )
    throw new Error('下载设置无效。')
  if (value.proxy) {
    const u = new URL(value.proxy)
    if (
      !['http:', 'https:', 'socks5:'].includes(u.protocol) ||
      u.username ||
      u.password ||
      (u.pathname !== '/' && u.pathname !== '')
    )
      throw Error('代理地址格式无效')
  }
  settings = { ...value }
  allowance = 0
  lastRefill = performance.now()
}
export const getDownloadProxy = (): string => settings.proxy || ''
export const threads = (): number => settings.threads
let allowance = 0
let lastRefill = performance.now()
export async function recordChunk(length: number, signal?: AbortSignal): Promise<void> {
  const target = meter.getStore()
  if (target) target.bytes += length
  let remaining = length
  while (remaining > 0 && settings.limitKiB) {
    signal?.throwIfAborted()
    const now = performance.now(),
      rate = settings.limitKiB * 1024
    allowance = Math.min(rate / 4, allowance + ((now - lastRefill) * rate) / 1000)
    lastRefill = now
    const consume = Math.min(remaining, Math.floor(allowance))
    remaining -= consume
    allowance -= consume
    if (remaining)
      await pause(Math.min(160, Math.max(10, (remaining * 1000) / rate)), undefined, { signal })
  }
}
export const adaptiveFallback = (url: string): boolean =>
  settings.source === 'auto' && !!mirrorUrl(new URL(url))
function mirrorUrl(url: URL): string | undefined {
  const base = 'https://bmclapi2.bangbang93.com'
  if (
    [
      'launchermeta.mojang.com',
      'piston-meta.mojang.com',
      'launcher.mojang.com',
      'piston-data.mojang.com'
    ].includes(url.hostname)
  )
    return base + url.pathname
  if (url.hostname === 'resources.download.minecraft.net') return base + '/assets' + url.pathname
  if (
    ['libraries.minecraft.net', 'maven.minecraftforge.net', 'maven.fabricmc.net'].includes(
      url.hostname
    )
  )
    return base + '/maven' + url.pathname
  if (url.hostname === 'meta.fabricmc.net') return base + '/fabric-meta' + url.pathname
  return undefined
}
export async function fetchGameFile(
  url: URL,
  signal?: AbortSignal,
  retry = false
): Promise<Response> {
  const alternative = mirrorUrl(url)
  const candidates =
    alternative && settings.source !== 'official'
      ? settings.source === 'mirror'
        ? [alternative, url.href]
        : [url.href, alternative]
      : [url.href]
  if (retry && candidates.length > 1) candidates.reverse()
  let last: unknown
  for (const [index, candidate] of candidates.entries()) {
    signal?.throwIfAborted()
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(new Error('下载源连接超时')),
      index === 0 && candidates.length > 1 ? 7000 : 30000
    )
    try {
      const response = await fetch(candidate, {
        signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
      })
      if (response.ok) return response
      await response.body?.cancel()
      throw new Error('下载服务 ' + new URL(candidate).hostname + ' 返回 HTTP ' + response.status)
    } catch (e) {
      last = e
    } finally {
      clearTimeout(timer)
    }
  }
  signal?.throwIfAborted()
  if (process.versions.electron) {
    const { session } = await import('electron')
    const proxy = getDownloadProxy()
    const ses = proxy
      ? session.fromPartition('mcl-download-' + encodeURIComponent(proxy))
      : session.defaultSession
    if (proxy) await ses.setProxy({ proxyRules: proxy })
    const r = await ses.fetch(url.href, { signal: signal ?? AbortSignal.timeout(30000) })
    if (r.ok) return r
    await r.body?.cancel()
  }
  throw last
}

export async function* downloadChunks(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
  detectSlow = false
): AsyncGenerator<Uint8Array> {
  const reader = body.getReader()
  let elapsed = 0,
    received = 0
  const current = meter.getStore()
  if (current) current.workers++
  try {
    while (true) {
      signal?.throwIfAborted()
      // Time only socket reads; intentional local throttling can take much longer.
      let stalled = false
      const timer = setTimeout(() => {
        stalled = true
        void reader.cancel().catch(() => {})
      }, 25000)
      const started = performance.now()
      let chunk: ReadableStreamReadResult<Uint8Array>
      try {
        chunk = await reader.read()
      } finally {
        clearTimeout(timer)
      }
      if (stalled) throw Error('下载停滞，正在尝试其他来源')
      if (chunk.done) return
      received += chunk.value.length
      elapsed += performance.now() - started
      if (detectSlow && elapsed > 12000 && (received * 1000) / elapsed < 4096)
        throw Error('下载源持续过慢，正在切换来源')
      await recordChunk(chunk.value.length, signal)
      yield chunk.value
    }
  } finally {
    if (current) current.workers--
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
