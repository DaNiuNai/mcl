import book from '@renderer/assets/minecraft/textures/item/knowledge_book.png'
import cart from '@renderer/assets/minecraft/textures/item/chest_minecart.png'
import eye from '@renderer/assets/minecraft/textures/item/ender_eye.png'
import journal from '@renderer/assets/minecraft/textures/item/writable_book.png'
import comparator from '@renderer/assets/minecraft/textures/item/comparator.png'
import spyglass from '@renderer/assets/minecraft/textures/item/spyglass.png'
import type { LauncherState } from '@shared/launcher'

export const pages = {
  home: { label: '启动台', icon: null },
  versions: { label: '版本管理', icon: book },
  downloads: { label: '下载中心', icon: cart },
  multiplayer: { label: '多人联机', icon: eye },
  tasks: { label: '任务中心', icon: journal },
  settings: { label: '设置', icon: comparator },
  more: { label: '更多', icon: spyglass }
}

export type Page = keyof typeof pages

export interface GamePageProps {
  state: LauncherState
  onDownloads: () => void
  onLaunch: (server?: string) => Promise<void>
}
