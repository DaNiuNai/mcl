import type { InstanceMetadata } from './instances'
import type { Appearance, NetworkConfig, ThirdIdentity } from './desktop'

export const defaultAccent = '#91c54c'

export interface Settings {
  gameDir: string
  javaPath: string
  memoryMb: number
  accent: string
  colorMode: 'dark' | 'light'
  interfaceSounds: boolean
  isolated: boolean
}
export interface Server {
  name: string
  address: string
}
export interface JavaInfo {
  path: string
  version: string
  major: number
}
export interface GameVersion extends InstanceMetadata {
  id: string
  type: string
  releaseTime: string
  javaMajor: number
  isolated?: boolean
}
export interface InstallTask {
  version: string
  loader?: 'fabric' | 'quilt'
  id?: string
  steps?: string[]
  speed?: number
  workers?: number
  bytes?: number
  status: 'queued' | 'running' | 'complete' | 'failed' | 'cancelled'
  stage: string
  completed: number
  total: number
  time: string
}
export interface LauncherState {
  settings: Settings
  versions: GameVersion[]
  selected: string
  username: string
  microsoft: string | null
  savedMicrosoft: string | null
  clientId: string
  java: JavaInfo | null
  servers: Server[]
  tasks: InstallTask[]
  logs: string[]
  appearance: Appearance
  network: NetworkConfig
  third: ThirdIdentity | null
  launches: number
}
export type MicrosoftLoginStage = 'refresh' | 'xbox' | 'minecraft' | 'license' | 'profile'
export type MicrosoftLoginProgress =
  | { stage: 'browser'; code: string; url: string; expiresAt: number; copied: boolean }
  | { stage: MicrosoftLoginStage }
