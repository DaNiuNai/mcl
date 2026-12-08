import { webUtils } from 'electron'
import { call } from '../ipc'
import type {
  Appearance,
  HelpArticle,
  NetworkConfig,
  Report,
  UpdateOptions,
  UpdateState
} from '../../shared/desktop'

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
  customDownload: (url: string) => call<boolean>('customDownload', url),
  cleanAssets: (remove: boolean) => call<{ count: number; bytes: number }>('cleanAssets', remove),
  updateApp: (
    action: 'info' | 'check' | 'download' | 'install' | 'save',
    feed?: string,
    options?: UpdateOptions
  ) => call<UpdateState>('updateApp', action, feed, options)
}
