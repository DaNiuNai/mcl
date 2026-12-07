import { app } from 'electron'
import updater from 'electron-updater'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { saveJson, checkPageUrl } from './desktop-content'
import { listCatalog } from './game-install'
import type { UpdateOptions, UpdateState } from '../shared/desktop'

interface Config extends UpdateOptions {
  feed: string
  lastRelease?: string
  lastSnapshot?: string
}
const { autoUpdater } = updater
const path = (): string => join(app.getPath('userData'), 'release-feed.json')
let config: Config = {
  feed: process.env.MCL_UPDATE_URL || '',
  startup: 'manual',
  release: false,
  snapshot: false
}
let available = false,
  ready = false,
  note = '',
  working = false,
  init: Promise<void> | undefined
function initialize(): Promise<void> {
  return (init ??= (async () => {
    try {
      config = { ...config, ...JSON.parse(await readFile(path(), 'utf8')) }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
    if (app.isPackaged && !existsSync(join(process.resourcesPath, 'app-update.yml'))) {
      autoUpdater.updateConfigPath = join(app.getAppPath(), 'resources', 'updater-default.yml')
    }
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.on('error', (e) => {
      note = e.message
    })
    autoUpdater.on('update-downloaded', () => {
      ready = true
    })
  })())
}
export async function updateApp(
  action: string,
  feed?: string,
  opts?: UpdateOptions
): Promise<UpdateState> {
  await initialize()
  if (action !== 'info') {
    if (working) throw Error('已有更新操作正在进行。')
    working = true
    try {
      const next = { ...config }
      if (feed !== undefined) next.feed = feed.trim() ? checkPageUrl(feed.trim()) : ''
      if (opts) {
        if (!['manual', 'notify', 'download'].includes(opts.startup)) throw Error('更新选项无效')
        Object.assign(next, {
          startup: opts.startup,
          release: opts.release === true,
          snapshot: opts.snapshot === true
        })
      }
      if (JSON.stringify(next) !== JSON.stringify(config)) {
        await saveJson(path(), next)
        if (config.feed !== next.feed) {
          available = false
          ready = false
        }
        config = next
      }
      if (action === 'save') note = '已保存更新设置'
      else {
        if (!config.feed) throw Error('请填写此重构版的发布源地址。')
        if (!app.isPackaged) throw Error('请使用已打包的应用检查更新。')
        autoUpdater.setFeedURL({ provider: 'generic', url: config.feed })
        if (action === 'check') {
          available = false
          ready = false
          const r = await autoUpdater.checkForUpdates()
          available = Boolean(r?.isUpdateAvailable)
          note = available ? '发现新版本 ' + r!.updateInfo.version : '当前已是最新版本'
        } else if (action === 'download' && available) {
          await autoUpdater.downloadUpdate()
          note = '更新包已下载'
        } else if (action === 'install' && ready) autoUpdater.quitAndInstall()
        else throw Error('请先检查并下载可用更新。')
      }
    } finally {
      working = false
    }
  }
  return {
    version: app.getVersion(),
    feed: config.feed,
    startup: config.startup,
    release: config.release,
    snapshot: config.snapshot,
    message: note,
    available,
    ready
  }
}
export async function startupUpdates(notify: (msg: string) => void): Promise<void> {
  await initialize()
  if (config.release || config.snapshot) {
    const versions = await listCatalog()
    for (const [kind, key] of [
      ['release', 'lastRelease'],
      ['snapshot', 'lastSnapshot']
    ] as const) {
      if (!config[kind]) continue
      const id = versions.find((v) => v.type === kind)?.id
      if (id) {
        if (config[key] && config[key] !== id)
          notify('Minecraft ' + (kind === 'release' ? '正式版' : '快照版') + ' ' + id + ' 已发布')
        config[key] = id
      }
    }
    await saveJson(path(), config)
  }
  if (app.isPackaged && config.feed && config.startup !== 'manual') {
    const result = await updateApp('check')
    if (result.available) {
      if (config.startup === 'download') await updateApp('download')
      notify(note + '。可在「更多 → 关于与鸣谢」查看。')
    }
  }
}
