import { ipcRenderer } from 'electron'
import type {
  CatalogPage,
  CatalogSearch,
  CatalogTag,
  ModLookup,
  PackExportItem,
  PackExportOptions,
  ResourceKind,
  ResourceProject,
  ResourceSource,
  ResourceVersion
} from '../../shared/catalog'
const call = <T>(name: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke('resources:' + name, ...args)
export const resourcesApi = {
  importResourceNames: () => call<number | null>('aliases'),
  resourceTags: (kind: ResourceKind, source: ResourceSource) =>
    call<CatalogTag[]>('tags', kind, source),
  currentResourceFilter: () => call<{ gameVersion: string; loader: string }>('currentFilter'),
  curseKeyAvailable: () => call<boolean>('keyStatus'),
  setCurseKey: (key: string) => call<void>('key', key),
  resourceWebsite: (id: string) => call<void>('web', id),
  exportSharesRoot: (id: string) => call<boolean>('shared', id),
  resourceProject: (id: string) => call<ResourceProject>('project', id),
  resourceSave: (kind: ResourceKind, id: string, name: string) =>
    call<string | null>('save', kind, id, name),
  installOnlinePack: (id: string, name: string) => call<void>('installPack', id, name),
  exportableFiles: (id: string) => call<PackExportItem[]>('files', id),
  exportInstancePack: (id: string, options: PackExportOptions) =>
    call<boolean>('export', id, options),
  packPreset: (options?: PackExportOptions) => call<PackExportOptions | null>('preset', options),
  lookupMods: (id: string, names: string[]) => call<ModLookup[]>('lookupMods', id, names),
  batchMods: (id: string, names: string[], action: 'enable' | 'disable' | 'delete' | 'update') =>
    call<void>('batchMods', id, names, action),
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
