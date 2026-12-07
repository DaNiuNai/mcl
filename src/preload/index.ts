import { desktopApi } from './desktop-api'
import { instancesApi } from './instances-api'
import { componentsApi } from './components-api'
import { resourcesApi } from './resources-api'
import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type {
  JavaInfo,
  LauncherState,
  MicrosoftLoginProgress,
  Server,
  Settings
} from '../shared/launcher'
import type { CatalogPage, CatalogSearch, ResourceVersion } from '../shared/catalog'

const call = <T>(name: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke('launcher:' + name, ...args)
function listen<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T): void => listener(value)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}
const api = {
  ...desktopApi,
  ...instancesApi,
  ...componentsApi,
  ...resourcesApi,
  platform: process.platform,
  onNotice: (listener: (text: string) => void) => listen('launcher:notice', listener),
  onGameError: (listener: (message: string) => void) => listen('launcher:gameError', listener),
  getState: () => call<LauncherState>('state'),
  onState: (listener: (s: LauncherState) => void) => listen('launcher:state', listener),
  onMicrosoftLogin: (listener: (progress: MicrosoftLoginProgress) => void) =>
    listen('launcher:microsoftLogin', listener),
  listVersions: () => call<{ id: string; type: string; releaseTime: string }[]>('catalog'),
  refresh: () => call<void>('refresh'),
  selectVersion: (id: string) => call<void>('select', id),
  installVersion: (id: string, loader?: 'fabric' | 'quilt') => call<void>('install', id, loader),
  installJava: (major: number) => call<void>('installJava', major),
  importPack: () => call<void>('importPack'),
  cancelInstall: (id?: string) => call<void>('cancel', id),
  launch: (server?: string) => call<void>('launch', server),
  saveSettings: (patch: Partial<Settings>) => call<void>('settings', patch),
  pickDirectory: () => call<string | null>('pickDir'),
  pickJava: () => call<string | null>('pickJava'),
  detectJava: () => call<JavaInfo | null>('java'),
  gameLog: () => call<{ fileName: string; text: string }>('gameLog'),
  openLogDirectory: () => call<void>('openLogDir'),
  openDirectory: () => call<void>('openDir'),
  openExternal: (url: string) => call<void>('openExternal', url),
  setUsername: (name: string) => call<void>('username', name),
  useMicrosoft: () => call<void>('useMicrosoft'),
  login: (clientId: string) => call<boolean>('login', clientId),
  cancelLogin: () => call<void>('cancelLogin'),
  logout: () => call<void>('logout'),
  addServer: (name: string, address: string) => call<void>('addServer', name, address),
  forgetServer: (address: string) => call<void>('forgetServer', address),
  discoverLan: () => call<Server[]>('lan'),
  listMods: (expected?: string) => call<string[]>('mods', expected),
  addMods: (expected?: string) => call<void>('addMods', expected),
  toggleMod: (name: string, expected?: string) => call<void>('toggleMod', name, expected),
  controlWindow: (action: 'close' | 'maximize' | 'minimize') => call<void>('window', action),
  searchResources: (options: CatalogSearch): Promise<CatalogPage> =>
    ipcRenderer.invoke('catalog:search', options),
  getResourceVersions: (
    projectId: string,
    gameVersion?: string,
    loader?: string
  ): Promise<ResourceVersion[]> =>
    ipcRenderer.invoke('catalog:versions', projectId, gameVersion, loader),
  saveResource: (versionId: string, fileName: string): Promise<string | null> =>
    ipcRenderer.invoke('catalog:save', versionId, fileName)
}
contextBridge.exposeInMainWorld('api', api)
export type LauncherAPI = typeof api
