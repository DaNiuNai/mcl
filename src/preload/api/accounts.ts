import { call, listen } from '../ipc'
import type { SkinModel, SkinProfile, ThirdIdentity } from '../../shared/desktop'
import type { MicrosoftLoginProgress } from '../../shared/launcher'

export const accountsApi = {
  onMicrosoftLogin: (listener: (progress: MicrosoftLoginProgress) => void) =>
    listen('launcher:microsoftLogin', listener),
  setUsername: (name: string) => call<void>('username', name),
  useMicrosoft: () => call<void>('useMicrosoft'),
  login: (clientId: string) => call<boolean>('login', clientId),
  cancelLogin: () => call<void>('cancelLogin'),
  logout: () => call<void>('logout'),
  msAccounts: () => call<{ name: string; uuid: string }[]>('msAccounts'),
  switchMs: (id: string) => call<boolean>('switchMs', id),
  removeMs: (id: string) => call<void>('removeMs', id),
  savedThird: () => call<ThirdIdentity | null>('savedThird'),
  useThird: () => call<void>('useThird'),
  thirdLogin: (
    provider: ThirdIdentity['provider'],
    server: string,
    name: string,
    password: string
  ) => call<void>('thirdLogin', provider, server, name, password),
  forgetThird: () => call<void>('forgetThird'),
  skinAvatar: () => call<string>('skinAvatar'),
  skinStatus: (online: boolean) =>
    call<{
      kind: string
      player?: string
      model?: SkinModel
      preview: string
      profile?: SkinProfile
    }>('skinStatus', online),
  offlineSkin: (kind: string, player: string, model?: SkinModel) =>
    call<void>('offlineSkin', kind, player, model),
  onlineSkin: (action: string, value = '') => call<void>('onlineSkin', action, value)
}
