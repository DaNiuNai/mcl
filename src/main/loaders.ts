import { installLoaderProfile, request } from './game-install'
import type { Progress } from './game-install'
import { safeId } from './game-metadata'

interface QuiltMetadata {
  loader: { version: string }
}

export async function installQuilt(
  root: string,
  gameVersion: string,
  progress: Progress,
  signal?: AbortSignal,
  loaderVersion?: string
): Promise<string> {
  const prefix =
    'https://meta.quiltmc.org/v3/versions/loader/' + encodeURIComponent(safeId(gameVersion))
  progress({ stage: '查询 Quilt Loader', completed: 0, total: 1 })

  let loader = loaderVersion
  if (!loader) {
    const entries: QuiltMetadata[] = await (await request(prefix, signal)).json()
    if (!Array.isArray(entries)) throw new Error('Quilt 官方版本列表无效')
    // The game-specific metadata is unordered and includes prereleases.
    loader = entries
      .map((entry) => entry.loader?.version)
      .filter(
        (version) => typeof version === 'string' && /^\d+\.\d+\.\d+(?:\+[^-]+)?$/.test(version)
      )
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0]
    if (!loader) throw new Error('此游戏版本没有稳定版 Quilt Loader')
  }

  const url = prefix + '/' + encodeURIComponent(safeId(loader)) + '/profile/json'
  const profile = Buffer.from(await (await request(url, signal)).arrayBuffer())
  return installLoaderProfile(root, gameVersion, 'Quilt', profile, progress, signal)
}

export {
  installForgeLoader,
  installLiteLoader,
  installOptiFineProfile,
  resolveOptiFine
} from './component-installers'
