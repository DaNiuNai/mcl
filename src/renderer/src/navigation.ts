import type { LauncherState } from '@shared/launcher'

export const pages = {
  home: { label: '启动台', icon: 'home' },
  versions: { label: '版本管理', icon: 'stack' },
  downloads: { label: '下载中心', icon: 'download' },
  multiplayer: { label: '多人联机', icon: 'network' },
  tasks: { label: '任务中心', icon: 'tasks' },
  settings: { label: '设置', icon: 'settings' },
  more: { label: '更多', icon: 'more' }
}

export type Page = keyof typeof pages

export interface GamePageProps {
  state: LauncherState
  onDownloads: () => void
  onLaunch: (server?: string) => Promise<void>
}
