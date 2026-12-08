import { app, dialog, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { readdir, lstat, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fetchGameFile, downloadChunks } from '../downloads/network'
import type { Appearance } from '../../shared/desktop'
import type { Progress } from '../game/install'

export async function customDownload(
  win: BrowserWindow,
  raw: string,
  run: (label: string, fn: (p: Progress, s: AbortSignal) => Promise<void>) => Promise<void>
): Promise<boolean> {
  const url = new URL(raw)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw Error('请输入 HTTP 或 HTTPS 文件地址。')
  const name =
    decodeURIComponent(basename(url.pathname))
      .replace(/[\\/:*?"<>|\p{Cc}]/gu, '_')
      .slice(0, 160) || 'download'
  const { filePath } = await dialog.showSaveDialog(win, { title: '自定义下载', defaultPath: name })
  if (!filePath) return false
  await run('下载 ' + basename(filePath), async (progress, signal) => {
    const response = await fetchGameFile(url, signal)
    if (!response.body) throw Error('下载响应为空')
    const tmp = join(dirname(filePath), '.' + randomUUID() + '.part')
    const total = Number(response.headers.get('content-length')) || 0
    try {
      let done = 0
      async function* data(): AsyncGenerator<Uint8Array> {
        for await (const chunk of downloadChunks(response.body!, signal)) {
          done += chunk.length
          progress({ stage: '下载文件', completed: done, total })
          yield chunk
        }
      }
      await pipeline(data(), createWriteStream(tmp, { flags: 'wx' }), { signal })
      signal.throwIfAborted()
      await rename(tmp, filePath)
    } finally {
      await rm(tmp, { force: true })
    }
  })
  return true
}
export async function cleanAssets(
  config: Appearance,
  remove: boolean
): Promise<{ count: number; bytes: number }> {
  const dir = join(app.getPath('userData'), 'custom'),
    keep = [config.background, config.homeFile, config.music]
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  let count = 0,
    bytes = 0
  for (const f of entries) {
    if (
      !f.isFile() ||
      !/^(background|homeFile|music)-[a-f\d-]{36}\.[a-z0-9]+$/i.test(f.name) ||
      keep.includes(f.name)
    )
      continue
    const path = join(dir, f.name),
      info = await lstat(path)
    if (!info.isFile()) continue
    if (remove) await rm(path)
    bytes += info.size
    count++
  }
  return { count, bytes }
}
