import { ipcRenderer } from 'electron'
import type {
  InstanceCategory,
  InstanceFolder,
  IsolationPolicy,
  LaunchFormData,
  LaunchOverrides,
  RootEntry
} from '../../shared/instances'
const invoke = <T>(name: string, ...values: unknown[]): Promise<T> =>
  ipcRenderer.invoke('launcher:instance:' + name, ...values)
export const instancesApi = {
  listRoots: () => invoke<RootEntry[]>('roots'),
  addRoot: () => invoke<void>('add-root'),
  useRoot: (path: string) => invoke<void>('use-root', path),
  renameRoot: (path: string, name: string) => invoke<void>('rename-root', path, name),
  forgetRoot: (path: string) => invoke<void>('forget-root', path),
  trashRoot: (path: string) => invoke<void>('trash-root', path),
  editInstance: (
    root: string,
    id: string,
    values: { description?: string; favorite?: boolean; category?: InstanceCategory }
  ) => invoke<void>('edit', root, id, values),
  pickInstanceIcon: (root: string, id: string, reset = false) =>
    invoke<void>('icon', root, id, reset),
  renameInstance: (root: string, id: string, name: string) =>
    invoke<void>('rename', root, id, name),
  trashInstance: (root: string, id: string) => invoke<void>('trash', root, id),
  openInstanceFolder: (root: string, id: string, folder: InstanceFolder) =>
    invoke<void>('open', root, id, folder),
  exportLaunchScript: (root: string, id: string) => invoke<void>('script', root, id),
  getLaunchSettings: (root: string, id: string) => invoke<LaunchFormData>('get-launch', root, id),
  saveLaunchSettings: (
    root: string,
    id: string,
    values: LaunchOverrides,
    policy: IsolationPolicy
  ) => invoke<void>('save-launch', root, id, values, policy)
}
