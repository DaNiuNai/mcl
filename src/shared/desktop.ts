export const minecraftAssetsUrl = 'https://github.com/InventivetalentDev/minecraft-assets/tree/26.3'

export type NetworkConfig = {
  source: 'auto' | 'official' | 'mirror'
  threads: number
  proxy?: string
  limitKiB: number
}
export const networkDefaults: NetworkConfig = { source: 'auto', threads: 10, limitKiB: 0 }
export interface Appearance {
  title: string
  background: string
  music: string
  volume: number
  hidden: string[]
  homeFile: string
  homeUrl: string
  useRemote: boolean
}
export const appearanceDefaults: Appearance = {
  title: 'PCL 方境',
  background: '',
  music: '',
  volume: 0.35,
  hidden: [],
  homeFile: '',
  homeUrl: '',
  useRemote: false
}
export interface HomeCard {
  title: string
  text: string
  link?: string
}
export interface HelpArticle {
  title: string
  category: string
  text: string
}
export interface Report {
  files: { name: string; text: string }[]
  findings: { title: string; detail: string; evidence: string }[]
}
export type SkinModel = 'auto' | 'classic' | 'slim'
export interface SkinProfile {
  skins: { id: string; url: string; state: string; variant: string }[]
  capes: { id: string; alias: string; url: string; state: string }[]
}
export interface ThirdIdentity {
  name: string
  uuid: string
  provider: 'authlib' | 'nide'
  server: string
}

export interface UpdateOptions {
  startup: 'manual' | 'notify' | 'download'
  release: boolean
  snapshot: boolean
}
export interface UpdateState extends UpdateOptions {
  version: string
  feed: string
  message: string
  available: boolean
  ready: boolean
}
