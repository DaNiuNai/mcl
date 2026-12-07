export type ResourceKind = 'mod' | 'modpack' | 'datapack' | 'resourcepack' | 'shader'
export interface CatalogSearch {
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
  author: string
  description: string
  icon: string
  downloads: number
}
export interface CatalogPage {
  projects: ResourceProject[]
  total: number
}
export interface ResourceVersion {
  id: string
  name: string
  number: string
  published: string
  gameVersions: string[]
  loaders: string[]
  files: { name: string; size: number }[]
}
