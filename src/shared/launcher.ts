export interface Settings {
  gameDir: string
  javaPath: string
  memoryMb: number
  accent: string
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
export interface GameVersion {
  id: string
  type: string
  releaseTime: string
  javaMajor: number
  isolated?: boolean
}
export interface InstallTask {
  version: string
  loader?: 'fabric' | 'quilt'
  status: 'running' | 'complete' | 'failed' | 'cancelled'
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
  launches: number
}
export interface DevicePrompt {
  code: string
  url: string
}
