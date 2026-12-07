import { ipcRenderer, webUtils } from 'electron'
import type {
  Appearance,
  HelpArticle,
  NetworkConfig,
  Report,
  SkinProfile,
  ThirdIdentity
} from '../shared/desktop'
const call = <T>(key: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke('launcher:' + key, ...args)
export const desktopApi = {
  network: (value: NetworkConfig) => call<void>('network', value),
  appearance: (value: Partial<Appearance>) => call<Appearance>('appearance', value),
  chooseContent: (kind: 'background' | 'music' | 'homeFile') =>
    call<Appearance>('contentPick', kind),
  loadHome: () => call<string>('homeLoad'),
  homeExample: () => call<void>('homeExample'),
  contentLink: (url: string) => call<void>('contentLink', url),
  helpArticles: () => call<HelpArticle[]>('helpArticles'),
  openHelp: () => call<void>('helpFolder'),
  diagnose: (kind: 'current' | 'last' | 'import' | 'export') =>
    call<Report | null>('diagnose', kind),
  dropFiles: (files: File[]) =>
    call<string>(
      'drop',
      files.map((file) => webUtils.getPathForFile(file))
    ),
  msAccounts: () => call<{ name: string; uuid: string }[]>('msAccounts'),
  switchMs: (id: string) => call<boolean>('switchMs', id),
  removeMs: (id: string) => call<void>('removeMs', id),
  savedThird: () => call<ThirdIdentity | null>('savedThird'),
  useThird: () => call<void>('useThird'),
  thirdLogin: (
    provider: ThirdIdentity['provider'],
    server: string,
    name: string,
    password: string
  ) => call<void>('thirdLogin', provider, server, name, password),
  forgetThird: () => call<void>('forgetThird'),
  skinAvatar: () => call<string>('skinAvatar'),
  skinStatus: (online: boolean) =>
    call<{
      kind: string
      player?: string
      model?: 'auto' | 'classic' | 'slim'
      preview: string
      profile?: SkinProfile
    }>('skinStatus', online),
  offlineSkin: (kind: string, player: string, model?: 'auto' | 'classic' | 'slim') =>
    call<void>('offlineSkin', kind, player, model),
  onlineSkin: (action: string, value = '') => call<void>('onlineSkin', action, value),
  customDownload: (url: string) => call<boolean>('customDownload', url),
  cleanAssets: (remove: boolean) => call<{ count: number; bytes: number }>('cleanAssets', remove),
  updateApp: (
    action: 'info' | 'check' | 'download' | 'install' | 'save',
    feed?: string,
    options?: import('../shared/desktop').UpdateOptions
  ) => call<import('../shared/desktop').UpdateState>('updateApp', action, feed, options)
}
