import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { downloadChunks } from '../downloads/network'

export async function writeResource(
  response: Response,
  path: string,
  size: number | undefined,
  hashes: { sha512?: string; sha1?: string },
  signal?: AbortSignal
): Promise<void> {
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error(`资源下载失败（HTTP ${response.status}）`)
  }
  if (!hashes.sha512 && !hashes.sha1) throw new Error('资源缺少校验值')
  const sha512 = hashes.sha512 ? createHash('sha512') : undefined
  const sha1 = hashes.sha1 ? createHash('sha1') : undefined
  let received = 0
  const verify = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      if (received > (size ?? 2 ** 31)) return callback(new Error('下载内容超出文件声明的大小。'))
      sha512?.update(chunk)
      sha1?.update(chunk)
      callback(null, chunk)
    }
  })
  await pipeline(
    downloadChunks(response.body, signal),
    verify,
    createWriteStream(path, { flags: 'wx' }),
    { signal }
  )
  if (
    (size !== undefined && received !== size) ||
    (sha512 && sha512.digest('hex') !== hashes.sha512?.toLowerCase()) ||
    (sha1 && sha1.digest('hex') !== hashes.sha1?.toLowerCase())
  )
    throw new Error('资源校验失败，请重新下载。')
}
