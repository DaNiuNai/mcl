import { Download, House, Layers, ListChecks, Network, PanelsTopLeft, Settings } from 'lucide-react'
import type { LauncherState } from '@shared/launcher'

export const pages = {
  home: { label: '启动台', icon: House },
  versions: { label: '版本管理', icon: Layers },
  downloads: { label: '下载中心', icon: Download },
  multiplayer: { label: '多人联机', icon: Network },
  tasks: { label: '任务中心', icon: ListChecks },
  settings: { label: '设置', icon: Settings },
  more: { label: '更多', icon: PanelsTopLeft }
}

export type Page = keyof typeof pages

export interface GamePageProps {
  state: LauncherState
  onDownloads: () => void
  onLaunch: (server?: string) => Promise<void>
}
