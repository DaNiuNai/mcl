import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export async function writeResource(
  response: Response,
  path: string,
  size: number,
  hashes: { sha512: string; sha1?: string },
  signal?: AbortSignal
): Promise<void> {
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error(`资源下载失败（HTTP ${response.status}）`)
  }
  const sha512 = createHash('sha512')
  const sha1 = hashes.sha1 ? createHash('sha1') : undefined
  let received = 0
  const verify = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      if (received > size) return callback(new Error('下载内容超出文件声明的大小。'))
      sha512.update(chunk)
      sha1?.update(chunk)
      callback(null, chunk)
    }
  })
  await pipeline(
    Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
    verify,
    createWriteStream(path, { flags: 'wx' }),
    { signal }
  )
  if (
    received !== size ||
    sha512.digest('hex') !== hashes.sha512.toLowerCase() ||
    (sha1 && sha1.digest('hex') !== hashes.sha1?.toLowerCase())
  )
    throw new Error('资源校验失败，请重新下载。')
}
