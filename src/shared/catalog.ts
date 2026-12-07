export type ResourceKind = 'mod' | 'modpack' | 'datapack' | 'resourcepack' | 'shader'
export interface CatalogSearch {
  source?: ResourceSource
  tag?: string
  kind: ResourceKind
  query: string
  gameVersion: string
  loader: string
  sort: 'relevance' | 'downloads' | 'updated'
  page: number
}
export interface ResourceProject {
  id: string
  title: string
  source?: Exclude<ResourceSource, 'all'>
  author: string
  description: string
  icon: string
  downloads: number
}
export interface CatalogPage {
  projects: ResourceProject[]
  pages?: number
  warning?: string
  total: number
}
export interface ResourceVersion {
  id: string
  name: string
  number: string
  dependencies?: { id: string; title: string; required: boolean }[]
  published: string
  gameVersions: string[]
  loaders: string[]
  files: { name: string; size: number }[]
}

export type ResourceSource = 'modrinth' | 'curseforge' | 'all'
export interface CatalogTag {
  value: string
  label: string
}
export interface PackExportItem {
  path: string
  size: number
}
export interface PackExportOptions {
  name: string
  version: string
  files: string[]
  bundle: boolean
  summary: string
}
export interface ModLookup {
  sha1?: string
  file: string
  projectId?: string
  title?: string
  current?: string
  update?: ResourceVersion
  error?: string
}
