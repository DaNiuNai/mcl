import { app, dialog, net, protocol, shell, type BrowserWindow } from 'electron'
import {
  mkdir,
  readFile,
  writeFile,
  rm,
  rename,
  readdir,
  stat,
  lstat,
  copyFile
} from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import type { Appearance, HelpArticle } from '../../shared/desktop'
const folder = (): string => join(app.getPath('userData'), 'custom')
export function storeMediaProtocol(get: () => Appearance): void {
  protocol.handle('mcl-media', (req) => {
    const key = new URL(req.url).hostname
    const file = key === 'background' ? get().background : key === 'music' ? get().music : ''
    if (!file || basename(file) !== file) return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(join(folder(), file)).href, { headers: req.headers })
  })
}
export async function chooseContent(
  kind: 'background' | 'music' | 'homeFile',
  win: BrowserWindow
): Promise<string | null> {
  const filters = {
    background: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
    music: ['mp3', 'ogg', 'wav', 'm4a', 'flac'],
    homeFile: ['json', 'xaml']
  }
  if (!Object.hasOwn(filters, kind)) throw Error('文件类型无效')
  const picked = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: '选择文件', extensions: filters[kind] }]
  })
  if (picked.canceled) return null
  return importContent(kind, picked.filePaths[0])
}
export async function importContent(
  kind: 'background' | 'music' | 'homeFile',
  file: string
): Promise<string> {
  const ext = extname(file).toLowerCase()
  const limit =
    kind === 'homeFile' ? 1024 * 1024 : kind === 'background' ? 32 * 1024 * 1024 : 256 * 1024 * 1024
  if (!(await stat(file)).isFile() || (await stat(file)).size > limit)
    throw Error('所选文件过大或无法读取')
  if (kind === 'homeFile' && !['.json', '.xaml'].includes(ext))
    throw Error('请选择 JSON 或 XAML 主页')
  await mkdir(folder(), { recursive: true })
  const name = kind + '-' + randomUUID() + ext
  if (kind === 'homeFile' && ext === '.json') {
    const raw = JSON.parse(await readFile(file, 'utf8'))
    const cards = Array.isArray(raw) ? raw : raw?.cards
    if (
      !Array.isArray(cards) ||
      !cards.every(
        (c) =>
          c && typeof c === 'object' && (typeof c.title === 'string' || typeof c.text === 'string')
      )
    )
      throw Error('主页 JSON 应包含 cards 数组及卡片标题或正文。')
  }
  const target = join(folder(), name),
    temp = target + '.part'
  try {
    await copyFile(file, temp)
    await rename(temp, target)
  } finally {
    await rm(temp, { force: true })
  }
  return name
}
export function checkPageUrl(value: string): string {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password)
    throw Error('在线主页须使用 HTTPS 地址。')
  return url.href
}
export async function loadHomepage(config: Appearance): Promise<string> {
  if (config.useRemote && config.homeUrl) {
    const res = await fetch(checkPageUrl(config.homeUrl), { signal: AbortSignal.timeout(15000) })
    if (!res.ok || !res.body) throw Error('主页服务返回 HTTP ' + res.status)
    const reader = res.body.getReader(),
      parts: Buffer[] = []
    let bytes = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.length
        if (bytes > 1024 * 1024) throw Error('主页超出 1 MiB')
        parts.push(Buffer.from(value))
      }
    } finally {
      await reader.cancel().catch(() => {})
    }
    return Buffer.concat(parts).toString('utf8')
  }
  if (!config.homeFile) return ''
  return readFile(join(folder(), basename(config.homeFile)), 'utf8')
}
export async function exportHomeExample(win: BrowserWindow): Promise<void> {
  const result = await dialog.showSaveDialog(win, {
    defaultPath: '主页示例.json',
    filters: [{ name: '主页', extensions: ['json'] }]
  })
  if (result.filePath)
    await writeFile(
      result.filePath,
      JSON.stringify(
        {
          cards: [
            { title: '服务器公告', text: '在这里填写公告、玩法说明或活动时间。' },
            { title: 'Minecraft 官网', text: '查看游戏新闻', link: 'https://www.minecraft.net/' }
          ]
        },
        null,
        2
      )
    )
}
export async function openHelpFolder(): Promise<void> {
  const dir = join(folder(), 'help')
  await mkdir(dir, { recursive: true })
  const error = await shell.openPath(dir)
  if (error) throw Error(error)
}
export async function extraHelp(): Promise<HelpArticle[]> {
  const dir = join(folder(), 'help')
  await mkdir(dir, { recursive: true })
  const articles: HelpArticle[] = []
  async function visit(path: string, depth: number): Promise<void> {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (articles.length >= 500) return
      const file = join(path, entry.name)
      if (entry.isDirectory() && depth < 3) {
        await visit(file, depth + 1)
        continue
      }
      if (
        !entry.isFile() ||
        !/[.](md|json)$/i.test(entry.name) ||
        (await stat(file)).size > 512 * 1024
      )
        continue
      const raw = await readFile(file, 'utf8')
      if (entry.name.endsWith('.md')) {
        const [first, ...body] = raw.split(/\r?\n/)
        articles.push({
          title: first.startsWith('# ') ? first.slice(2) : basename(file, '.md'),
          text: first.startsWith('# ') ? body.join('\n') : raw,
          category: depth ? basename(path) : '自定义'
        })
      } else {
        try {
          const obj = JSON.parse(raw)
          let content = obj.text ?? obj.content
          if (!content && typeof obj.Title === 'string') {
            const xaml = file.replace(/\.json$/i, '.xaml')
            if ((await lstat(xaml)).isFile() && (await stat(xaml)).size < 512 * 1024)
              content = (await readFile(xaml, 'utf8'))
                .replace(/\bText="([^"]*)"/g, '>$1<')
                .replace(/<[^>]*>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
          }
          if (typeof (obj.title ?? obj.Title) === 'string' && typeof content === 'string')
            articles.push({
              title: obj.title ?? obj.Title,
              text: content,
              category: String(obj.category ?? obj.Types?.[0] ?? '自定义')
            })
        } catch {
          continue
        }
      }
    }
  }
  await visit(dir, 0)
  return articles
}
export async function saveJson(path: string, data: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = path + '.' + randomUUID() + '.new'
  try {
    await writeFile(temp, JSON.stringify(data), { mode: 0o600 })
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}
