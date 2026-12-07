export type LoaderFamily = 'vanilla' | 'forge' | 'neoforge' | 'fabric' | 'quilt' | 'liteloader'
export type AddonKind = 'fabricApi' | 'optifine' | 'optifabric'
export type ComponentKind = Exclude<LoaderFamily, 'vanilla'> | AddonKind
export interface ComponentBuild {
  id: string
  label: string
  recommended?: boolean
  note?: string
}
export interface ComponentSelection {
  game: string
  name: string
  loader: LoaderFamily
  build: string
  liteAddon?: string
  fabricApi?: string
  optifine?: string
  optifabric?: string
  editing?: string
}
export interface ComponentFile {
  token: string
  label: string
}
