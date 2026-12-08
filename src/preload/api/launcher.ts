import { call, listen } from '../ipc'
import type { JavaInfo, LauncherState, Server, Settings } from '../../shared/launcher'

export const launcherApi = {
  platform: process.platform,
  onNotice: (listener: (text: string) => void) => listen('launcher:notice', listener),
  onGameError: (listener: (message: string) => void) => listen('launcher:gameError', listener),
  getState: () => call<LauncherState>('state'),
  onState: (listener: (s: LauncherState) => void) => listen('launcher:state', listener),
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
  addServer: (name: string, address: string) => call<void>('addServer', name, address),
  forgetServer: (address: string) => call<void>('forgetServer', address),
  discoverLan: () => call<Server[]>('lan'),
  listMods: (expected?: string) => call<string[]>('mods', expected),
  addMods: (expected?: string) => call<void>('addMods', expected),
  toggleMod: (name: string, expected?: string) => call<void>('toggleMod', name, expected),
  controlWindow: (action: 'close' | 'maximize' | 'minimize') => call<void>('window', action)
}
