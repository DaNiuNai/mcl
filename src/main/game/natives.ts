import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileUnder } from './metadata'
import { ZipArchive } from '../archives/zip-reader'

export async function extractNativeJar(
  jar: string,
  destination: string,
  excludes: string[]
): Promise<void> {
  const maxSize = 256 * 1024 * 1024
  const archive = await ZipArchive.open(jar, maxSize)
  try {
    let total = 0
    for (const entry of archive.entries) {
      if (
        excludes.some((prefix) => entry.name.startsWith(prefix)) ||
        !/\.(dll|dylib|jnilib|so(?:\.\d+)*)$/i.test(entry.name)
      )
        continue
      total += entry.size
      if (!entry.size || total > maxSize) throw new Error('原生依赖文件为空或过大')
      const target = fileUnder(destination, entry.name)
      await mkdir(dirname(target), { recursive: true })
      await archive.write(entry, target, 0o755, undefined, 'w')
    }
  } finally {
    await archive.close()
  }
}
