import { ZipArchive } from '../archives/zip-reader'
import { randomUUID } from 'node:crypto'
import { lstat, link, readFile, realpath, rename, rm, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { safeId } from '../game/metadata'
import {
  downloadResource,
  getProject,
  getResourceVersions,
  modrinth,
  resolveResource,
  type ApiVersion
} from './catalog'
import { cfFingerprint, hasCurseKey } from './curseforge'
import { dependenciesFor, fileHashes } from '../modpacks/export'
import type { ModLookup } from '../../shared/catalog'
import type { Progress } from '../game/install'
export async function modPath(workDir: string, name: string): Promise<string> {
  if (!/\.jar(?:\.disabled)?$/i.test(name)) throw new Error('文件不是实例中的模组')
  const root = await realpath(workDir)
  const path = join(root, 'mods', safeId(name))
  if ((await realpath(path)) !== path || !(await lstat(path)).isFile())
    throw new Error('模组文件无效')
  return path
}
async function localMod(path: string): Promise<{ title?: string; current?: string }> {
  try {
    const jar = await ZipArchive.open(path, 256 * 1024 * 1024)
    try {
      const entry = jar.entries.find((e) =>
        [
          'fabric.mod.json',
          'quilt.mod.json',
          'META-INF/mods.toml',
          'META-INF/neoforge.mods.toml',
          'mcmod.info'
        ].includes(e.name)
      )
      if (!entry) return {}
      const text = await jar.readText(entry, 1024 * 1024)
      if (entry.name.endsWith('.toml'))
        return {
          title: text.match(/^\s*displayName\s*=\s*["']([^"']+)/m)?.[1],
          current: text.match(/^\s*version\s*=\s*["']([^"']+)/m)?.[1]
        }
      const json = JSON.parse(text)
      const mod = json.quilt_loader || (Array.isArray(json) ? json[0] : json)
      return {
        title: mod.metadata?.name ?? mod.name ?? mod.id,
        current: typeof mod.version === 'string' ? mod.version : undefined
      }
    } finally {
      await jar.close()
    }
  } catch {
    return {}
  }
}
function fingerprint(data: Buffer): number {
  let length = 0
  for (const b of data) if (b !== 9 && b !== 10 && b !== 13 && b !== 32) data[length++] = b
  const mul = (a: number): number => Math.imul(a, 0x5bd1e995)
  let h = 1 ^ length,
    i = 0
  for (; i + 4 <= length; i += 4) {
    let k = mul(data.readUInt32LE(i))
    k = mul(k ^ (k >>> 24))
    h = mul(h) ^ k
  }
  if (length - i === 3) h ^= data[i + 2] << 16
  if (length - i >= 2) h ^= data[i + 1] << 8
  if (length - i >= 1) h = mul(h ^ data[i])
  h = mul(h ^ (h >>> 13))
  return (h ^ (h >>> 15)) >>> 0
}
export async function lookupMods(
  root: string,
  id: string,
  workDir: string,
  names: string[],
  progress?: Progress,
  signal?: AbortSignal
): Promise<ModLookup[]> {
  const deps = await dependenciesFor(root, id)
  const loader = deps['fabric-loader']
    ? 'fabric'
    : deps['quilt-loader']
      ? 'quilt'
      : deps.neoforge
        ? 'neoforge'
        : deps.forge
          ? 'forge'
          : ''
  const out: ModLookup[] = []
  for (const name of [...new Set(names)]) {
    let meta: { title?: string; current?: string } = {}
    signal?.throwIfAborted()
    try {
      const path = await modPath(workDir, name)
      meta = await localMod(path)
      const { sha1 } = await fileHashes(path, signal)
      let currentDate = '',
        compatible = loader
      let projectId = '',
        current = ''
      try {
        const found = await modrinth<ApiVersion>(
          'version_file/' + sha1,
          new URLSearchParams({ algorithm: 'sha1' })
        )
        projectId = found.project_id
        current = found.id
        currentDate = found.date_published
        compatible ||=
          found.loaders?.find((v) => ['fabric', 'forge', 'quilt', 'neoforge'].includes(v)) ?? ''
      } catch (e) {
        if ((e as { status?: number }).status !== 404 && !hasCurseKey()) throw e
      }
      if (!projectId && hasCurseKey() && (await lstat(path)).size < 256 * 1024 * 1024) {
        const found = await cfFingerprint(fingerprint(await readFile(path)))
        if (found) {
          projectId = found.projectId
          current = found.version
        }
      }
      if (!projectId) {
        out.push({ file: name, ...meta, error: '资源平台未收录' })
        continue
      }
      const project = await getProject(projectId)
      const versions = (await getResourceVersions(projectId, deps.minecraft, compatible)).sort(
        (a, b) => b.published.localeCompare(a.published)
      )
      const local = versions.find((v) => v.id === current)
      const next = versions[0]
      out.push({
        file: name,
        sha1,
        projectId,
        title: project.title,
        current: local?.name || current,
        update:
          next &&
          next.id !== current &&
          (local?.published || currentDate) &&
          next.published > (local?.published || currentDate)
            ? next
            : undefined
      })
    } catch (e) {
      out.push({ file: name, ...meta, error: e instanceof Error ? e.message : String(e) })
    } finally {
      progress?.({ stage: '查询模组版本', completed: out.length, total: names.length })
    }
  }
  return out
}
export async function updateMods(
  root: string,
  id: string,
  workDir: string,
  names: string[],
  progress: Progress,
  signal: AbortSignal
): Promise<void> {
  const updates = await lookupMods(root, id, workDir, names, progress, signal)
  const failures: string[] = []
  for (const [i, mod] of updates.entries()) {
    signal.throwIfAborted()
    if (mod.error) {
      failures.push(mod.file + '：' + mod.error)
      continue
    }
    const next = mod.update
    if (!next?.files.length) continue
    const name = next.files[0].name
    if (!/\.jar$/i.test(name)) {
      failures.push('新版本没有适用的 JAR：' + mod.file)
      continue
    }
    const old = await modPath(workDir, mod.file)
    const target = join(
      workDir,
      'mods',
      safeId(name) + (mod.file.endsWith('.disabled') ? '.disabled' : '')
    )
    const temp = join(workDir, 'mods', '.update-' + randomUUID())
    try {
      await downloadResource(await resolveResource(next.id, name), temp, signal)
      signal.throwIfAborted()
      if ((await fileHashes(old, signal)).sha1 !== mod.sha1)
        throw new Error('原模组在下载期间发生变化，请重新查询')
      if (old === target) await rename(temp, target)
      else {
        await link(temp, target)
        try {
          await unlink(old)
        } catch (e) {
          await unlink(target)
          throw e
        }
      }
    } catch (e) {
      failures.push(mod.file + '：' + (e instanceof Error ? e.message : String(e)))
    } finally {
      await rm(temp, { force: true })
    }
    progress({ stage: '更新模组', completed: i + 1, total: updates.length })
  }
  signal.throwIfAborted()
  if (failures.length) throw new Error(failures.join('\n'))
}
