export type InstanceCategory = 'auto' | 'normal' | 'modded' | 'rare' | 'hidden'
export type IsolationPolicy = 'global' | 'none' | 'modded' | 'preview' | 'modded-preview' | 'all'
export type WindowBehavior = 'keep' | 'hide' | 'minimize' | 'quit'
export type LoginMode = 'any' | 'microsoft' | 'offline' | 'nide' | 'authlib'
export interface InstanceMetadata {
  modded?: boolean
  favorite?: boolean
  description?: string
  category?: InstanceCategory
  icon?: string
  error?: string
}
export interface LaunchOverrides {
  isolated?: boolean
  javaPath?: string
  javaMajor?: number
  memoryMode?: 'fixed' | 'auto'
  memoryMb?: number
  windowMode?: 'default' | 'custom' | 'fullscreen' | 'launcher'
  width?: number
  height?: number
  behavior?: WindowBehavior
  priority?: 'normal' | 'low' | 'high'
  gc?: 'default' | 'g1' | 'zgc'
  jvmArgs?: string
  gameArgs?: string
  beforeCommand?: string
  waitCommand?: boolean
  server?: string
  loginMode?: LoginMode
  authServer?: string
}
export interface RootEntry {
  path: string
  name: string
}
export interface LaunchFormData {
  root: string
  id: string
  values: LaunchOverrides
  inherited: LaunchOverrides
  isolationPolicy: IsolationPolicy
}
export type InstanceFolder =
  'version' | 'saves' | 'mods' | 'screenshots' | 'resourcepacks' | 'shaderpacks' | 'logs'

export const categories: Record<InstanceCategory, string> = {
  auto: '自动',
  normal: '常规版本',
  modded: '可安装模组',
  rare: '不常用',
  hidden: '隐藏'
}
