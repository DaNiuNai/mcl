import { ipcRenderer, type IpcRendererEvent } from 'electron'

export const call = <T>(name: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke('launcher:' + name, ...args)

export function listen<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T): void => listener(value)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}
