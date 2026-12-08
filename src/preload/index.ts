import { contextBridge } from 'electron'
import { accountsApi } from './api/accounts'
import { componentsApi } from './api/components'
import { desktopApi } from './api/desktop'
import { instancesApi } from './api/instances'
import { launcherApi } from './api/launcher'
import { resourcesApi } from './api/resources'

const api = {
  ...accountsApi,
  ...componentsApi,
  ...desktopApi,
  ...instancesApi,
  ...launcherApi,
  ...resourcesApi
}

contextBridge.exposeInMainWorld('api', api)
export type LauncherAPI = typeof api
