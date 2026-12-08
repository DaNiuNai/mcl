import { nativeImage } from 'electron'
import { offlineUuid } from '../game/launch'
import type { SkinModel } from '../../shared/desktop'

const defaultNames = ['alex', 'ari', 'efe', 'kai', 'makena', 'noor', 'steve', 'sunny', 'zuri']
function uuidHash(uuid: string): number {
  const b = Buffer.from(uuid, 'hex')
  return b.readInt32BE(0) ^ b.readInt32BE(4) ^ b.readInt32BE(8) ^ b.readInt32BE(12)
}
export function defaultSkin(
  name: string,
  model: SkinModel,
  recent: boolean
): { uuid: string; path: string } {
  const bytes = Buffer.from(offlineUuid(name), 'hex')
  for (let i = 0; i < 65536; i++) {
    const uuid = bytes.toString('hex'),
      hash = uuidHash(uuid),
      index = ((hash % 18) + 18) % 18
    const slim = recent ? index < 9 : (hash & 1) !== 0
    if (
      model === 'auto' ||
      (index < 9 === (model === 'slim') && ((hash & 1) !== 0) === (model === 'slim'))
    )
      return {
        uuid,
        path: recent
          ? 'player/' + (slim ? 'slim' : 'wide') + '/' + defaultNames[index % 9] + '.png'
          : slim
            ? 'alex.png'
            : 'steve.png'
      }
    bytes.writeUInt16BE((bytes.readUInt16BE(14) + 1) & 65535, 14)
  }
  throw Error('无法生成所选离线皮肤模型。')
}
// Legacy (64×32) layouts store only the right arm and leg. Populate the mirrored faces
// on the 64×64 base layer so a resource-pack texture works without the online skin loader.
export function fitSkin(png: Buffer, legacy: boolean): Buffer {
  const img = nativeImage.createFromBuffer(png)
  const { height } = img.getSize()
  if (legacy) return height === 32 ? png : img.crop({ x: 0, y: 0, width: 64, height: 32 }).toPNG()
  if (height !== 32) return png
  const source = img.toBitmap(),
    target = Buffer.alloc(64 * 64 * 4)
  source.copy(target)
  for (const [fromX, toX] of [
    [0, 16],
    [40, 32]
  ]) {
    for (const [sx, sy, dx, dy, w, h] of [
      [4, 16, 4, 48, 4, 4],
      [8, 16, 8, 48, 4, 4],
      [8, 20, 0, 52, 4, 12],
      [4, 20, 4, 52, 4, 12],
      [0, 20, 8, 52, 4, 12],
      [12, 20, 12, 52, 4, 12]
    ]) {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const si = ((sy + y) * 64 + fromX + sx + x) * 4,
            di = ((dy + y) * 64 + toX + dx + w - 1 - x) * 4
          source.copy(target, di, si, si + 4)
        }
    }
  }
  return nativeImage.createFromBitmap(target, { width: 64, height: 64 }).toPNG()
}
