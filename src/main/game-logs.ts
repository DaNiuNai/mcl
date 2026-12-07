import { constants } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { join } from 'node:path'

const tailSize = 64 * 1024
const empty = { fileName: '', text: '' }

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}

export async function getLogDirectory(workDir: string): Promise<string> {
  const logs = join(await realpath(workDir), 'logs')
  const info = await lstat(logs)
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('游戏日志目录无效。')
  return logs
}

export function redact(text: string): string {
  return text
    .replace(/\b(Bearer|Basic)[ \t]+[\w.~+/=-]+/gi, '$1 [已隐藏]')
    .replace(/\bXBL3\.0[ \t]+x=[^\s"',\]]+/gi, 'XBL3.0 [已隐藏]')
    .replace(
      /((?:--(?:accessToken|clientToken|session)[\s"',:=]+|\b(?:access[_-]?token|refresh[_-]?token|client[_-]?token|id[_-]?token|session[_-]?token|client[_-]?secret|token)\b["']?\s*[:=]\s*["']?))[^\s"'\],}&;]+/gi,
      '$1[已隐藏]'
    )
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, '[已隐藏]')
}

export async function getGameLog(workDir: string): Promise<{ fileName: string; text: string }> {
  try {
    const dir = await getLogDirectory(workDir)
    const candidates: { name: string; time: number; dev: number; ino: number }[] = []
    for await (const entry of await opendir(dir)) {
      if (!entry.isFile() || !/^(latest|launcher-.+)\.log$/i.test(entry.name)) continue
      const info = await lstat(join(dir, entry.name)).catch((error) => {
        if (missing(error)) return null
        throw error
      })
      if (info?.isFile())
        candidates.push({ name: entry.name, time: info.mtimeMs, dev: info.dev, ino: info.ino })
    }
    candidates.sort((a, b) => b.time - a.time || b.name.localeCompare(a.name))
    for (const file of candidates) {
      const path = join(dir, file.name)
      const handle = await open(
        path,
        constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
      ).catch((error) => {
        if (missing(error) || error.code === 'ELOOP') return null
        throw error
      })
      if (!handle) continue
      try {
        const info = await handle.stat()
        if (
          !info.isFile() ||
          info.dev !== file.dev ||
          info.ino !== file.ino ||
          (await realpath(path)) !== path
        )
          continue
        const size = Math.min(info.size, tailSize)
        const start = info.size - size
        const bytes = Buffer.alloc(size)
        let offset = 0
        while (offset < size) {
          const { bytesRead } = await handle.read(bytes, offset, size - offset, start + offset)
          if (!bytesRead) break
          offset += bytesRead
        }
        let content = new TextDecoder().decode(bytes.subarray(0, offset), { stream: true })
        const lastByte = Buffer.alloc(1)
        if (start > 0) await handle.read(lastByte, 0, 1, start - 1)
        if (start > 0 && lastByte[0] !== 10) {
          // The prefix of a line may carry the token label. Only expose complete lines after a cut.
          const newline = content.indexOf('\n')
          content = newline < 0 ? '[单行日志超过 64 KiB，已省略]' : content.slice(newline + 1)
        }
        return { fileName: file.name, text: redact(content) }
      } finally {
        await handle.close()
      }
    }
  } catch (error) {
    if (!missing(error)) throw error
  }
  return empty
}
