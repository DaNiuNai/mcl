import { open } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { Readable, Transform, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { crc32, createInflateRaw } from 'node:zlib'

export interface ZipEntry {
  name: string
  method: number
  checksum: number
  packed: number
  size: number
  offset: number
}

async function readRange(handle: FileHandle, offset: number, length: number): Promise<Buffer> {
  const bytes = Buffer.allocUnsafe(length)
  for (let position = 0; position < length;) {
    const { bytesRead } = await handle.read(bytes, position, length - position, offset + position)
    if (!bytesRead) throw new Error('ZIP 文件内容不完整')
    position += bytesRead
  }
  return bytes
}

export class ZipArchive {
  private constructor(
    private handle: FileHandle,
    private centralOffset: number,
    readonly entries: ZipEntry[]
  ) {}

  static async open(path: string, maxSize: number): Promise<ZipArchive> {
    const handle = await open(path, 'r')
    try {
      const { size } = await handle.stat()
      if (size < 22 || size > maxSize) throw new Error('ZIP 文件大小无效或超过限制')
      const tail = await readRange(handle, Math.max(0, size - 65557), Math.min(size, 65557))
      let end = tail.length - 22
      while (
        end >= 0 &&
        (tail.readUInt32LE(end) !== 0x06054b50 ||
          end + 22 + tail.readUInt16LE(end + 20) !== tail.length)
      )
        end--
      if (end < 0 || tail.readUInt32LE(end + 4) !== 0)
        throw new Error('无法读取 ZIP 目录或分卷压缩包')
      const count = tail.readUInt16LE(end + 10)
      const length = tail.readUInt32LE(end + 12)
      const offset = tail.readUInt32LE(end + 16)
      if (length > 32 * 1024 * 1024 || offset + length > size - tail.length + end)
        throw new Error('ZIP 目录大小无效')
      const central = await readRange(handle, offset, length)
      const entries: ZipEntry[] = []
      let cursor = 0
      for (let i = 0; i < count; i++) {
        if (cursor + 46 > central.length || central.readUInt32LE(cursor) !== 0x02014b50)
          throw new Error('ZIP 目录损坏')
        const nameLength = central.readUInt16LE(cursor + 28)
        const next =
          cursor +
          46 +
          nameLength +
          central.readUInt16LE(cursor + 30) +
          central.readUInt16LE(cursor + 32)
        if (next > central.length) throw new Error('ZIP 条目长度无效')
        const name = central.toString('utf8', cursor + 46, cursor + 46 + nameLength)
        const mode = (central.readUInt32LE(cursor + 38) >>> 16) & 0xf000
        if (mode && mode !== 0x8000 && mode !== 0x4000)
          throw new Error('ZIP 包含不支持的链接或特殊文件')
        if (central.readUInt16LE(cursor + 8) & 1) throw new Error('暂不支持加密的 ZIP 文件')
        entries.push({
          name,
          method: central.readUInt16LE(cursor + 10),
          checksum: central.readUInt32LE(cursor + 16),
          packed: central.readUInt32LE(cursor + 20),
          size: central.readUInt32LE(cursor + 24),
          offset: central.readUInt32LE(cursor + 42)
        })
        cursor = next
      }
      return new ZipArchive(handle, offset, entries)
    } catch (error) {
      await handle.close()
      throw error
    }
  }

  close(): Promise<void> {
    return this.handle.close()
  }

  private async extract(entry: ZipEntry, sink: Writable, signal?: AbortSignal): Promise<void> {
    try {
      signal?.throwIfAborted()
      if (entry.offset + 30 > this.centralOffset) throw new Error('ZIP 本地文件头位置无效')
      const header = await readRange(this.handle, entry.offset, 30)
      const start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
      if (
        header.readUInt32LE(0) !== 0x04034b50 ||
        start + entry.packed > this.centralOffset ||
        header.readUInt16LE(8) !== entry.method ||
        ![0, 8].includes(entry.method)
      )
        throw new Error('ZIP 压缩格式无效')
      const handle = this.handle
      async function* chunks(): AsyncGenerator<Buffer> {
        for (let position = 0; position < entry.packed;) {
          signal?.throwIfAborted()
          const data = await readRange(
            handle,
            start + position,
            Math.min(128 * 1024, entry.packed - position)
          )
          position += data.length
          yield data
        }
      }
      let size = 0,
        checksum = 0
      const verify = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          size += chunk.length
          if (size > entry.size) return done(new Error('ZIP 内容超出声明大小'))
          checksum = crc32(chunk, checksum)
          done(null, chunk)
        },
        flush(done) {
          done(
            size === entry.size && checksum === entry.checksum
              ? undefined
              : new Error('ZIP 文件校验失败：' + entry.name)
          )
        }
      })
      const source = Readable.from(chunks())
      if (entry.method === 8) await pipeline(source, createInflateRaw(), verify, sink, { signal })
      else await pipeline(source, verify, sink, { signal })
    } catch (error) {
      sink.destroy()
      throw error
    }
  }

  async readTextTail(entry: ZipEntry, maxBytes: number): Promise<string> {
    if (entry.size <= maxBytes) return this.readText(entry, maxBytes)
    const ring = Buffer.alloc(maxBytes)
    let position = 0
    await this.extract(
      entry,
      new Writable({
        write(chunk: Buffer, _enc, done) {
          if (chunk.length >= maxBytes) {
            chunk.copy(ring, 0, chunk.length - maxBytes)
            position = 0
          } else {
            const first = Math.min(maxBytes - position, chunk.length)
            chunk.copy(ring, position, 0, first)
            if (first < chunk.length) chunk.copy(ring, 0, first)
            position = (position + chunk.length) % maxBytes
          }
          done()
        }
      })
    )
    const text = Buffer.concat([ring.subarray(position), ring.subarray(0, position)]).toString(
      'utf8'
    )
    const newline = text.indexOf('\n')
    return newline >= 0 ? text.slice(newline + 1) : '[省略超长单行]'
  }
  async readText(entry: ZipEntry, maxBytes: number, signal?: AbortSignal): Promise<string> {
    if (entry.size > maxBytes) throw new Error('ZIP 元数据过大')
    const chunks: Buffer[] = []
    await this.extract(
      entry,
      new Writable({
        write(chunk: Buffer, _encoding, done) {
          chunks.push(chunk)
          done()
        }
      }),
      signal
    )
    return Buffer.concat(chunks).toString('utf8')
  }

  async write(
    entry: ZipEntry,
    destination: string,
    mode: number,
    signal?: AbortSignal,
    flags: 'w' | 'wx' = 'wx'
  ): Promise<void> {
    const file = await open(destination, flags, mode)
    const sink = new Writable({
      write(chunk: Buffer, _encoding, done) {
        file.writeFile(chunk).then(() => done(), done)
      }
    })
    try {
      await this.extract(entry, sink, signal)
    } finally {
      await file.close()
    }
  }
}
