import { ipcRenderer } from 'electron'
import type {
  ComponentKind,
  ComponentBuild,
  ComponentSelection,
  ComponentFile
} from '../../shared/components'
const call = <T>(name: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke('components:' + name, ...args)
export const componentsApi = {
  componentVersions: (game: string, kind: ComponentKind) =>
    call<ComponentBuild[]>('versions', game, kind),
  componentSetup: (id: string) => call<ComponentSelection>('setup', id),
  applyComponents: (selection: ComponentSelection) => call<void>('apply', selection),
  componentFile: (kind: ComponentKind, game: string) =>
    call<ComponentFile | null>('file', kind, game),
  saveGameJar: (game: string, kind: 'client' | 'server') => call<string | null>('jar', game, kind),
  gameWiki: (game: string) => call<void>('wiki', game),
  gameChangelog: (game: string) => call<string>('changes', game)
}
