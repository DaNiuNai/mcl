import { createReadStream } from 'node:fs'
import { open, rm } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { safeId } from '../game/metadata'

export interface ZipInput {
  name: string
  path?: string
  data?: Buffer
}
export async function writeZip(
  path: string,
  entries: ZipInput[],
  signal?: AbortSignal,
  progress?: (done: number, total: number) => void
): Promise<void> {
  if (entries.length >= 65535) throw new Error('ZIP 文件数量超过上限')
  const file = await open(path, 'wx')
  let ok = false,
    position = 0
  const directory: Buffer[] = []
  async function write(data: Buffer): Promise<void> {
    signal?.throwIfAborted()
    if (position + data.length >= 0xffffffff) throw new Error('导出超过标准 ZIP 的 4 GB 上限')
    await file.writeFile(data)
    position += data.length
  }
  try {
    for (const [i, entry] of entries.entries()) {
      entry.name.split('/').forEach(safeId)
      const name = Buffer.from(entry.name)
      const start = position
      const header = Buffer.alloc(30)
      header.writeUInt32LE(0x04034b50)
      header.writeUInt16LE(20, 4)
      header.writeUInt16LE(0x808, 6)
      header.writeUInt16LE(0x21, 12)
      header.writeUInt16LE(name.length, 26)
      await write(header)
      await write(name)
      let crc = 0,
        size = 0
      const blocks = entry.data !== undefined ? [entry.data] : createReadStream(entry.path!)
      for await (const chunk of blocks) {
        const bytes = Buffer.from(chunk)
        crc = crc32(bytes, crc)
        size += bytes.length
        await write(bytes)
      }
      const desc = Buffer.alloc(16)
      desc.writeUInt32LE(0x08074b50)
      desc.writeUInt32LE(crc, 4)
      desc.writeUInt32LE(size, 8)
      desc.writeUInt32LE(size, 12)
      await write(desc)
      const central = Buffer.alloc(46)
      central.writeUInt32LE(0x02014b50)
      central.writeUInt16LE(20, 4)
      central.writeUInt16LE(20, 6)
      central.writeUInt16LE(0x808, 8)
      central.writeUInt16LE(0x21, 14)
      central.writeUInt32LE(crc, 16)
      central.writeUInt32LE(size, 20)
      central.writeUInt32LE(size, 24)
      central.writeUInt16LE(name.length, 28)
      central.writeUInt32LE(start, 42)
      directory.push(central, name)
      progress?.(i + 1, entries.length)
    }
    const start = position
    for (const chunk of directory) await write(chunk)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50)
    end.writeUInt16LE(entries.length, 8)
    end.writeUInt16LE(entries.length, 10)
    end.writeUInt32LE(position - start, 12)
    end.writeUInt32LE(start, 16)
    await write(end)
    ok = true
  } finally {
    await file.close()
    if (!ok) await rm(path, { force: true })
  }
}
