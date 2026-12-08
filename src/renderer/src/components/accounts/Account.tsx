import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel, FieldGroup } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Card, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { useEffect, useRef, useState } from 'react'
import type { LauncherState } from '@shared/launcher'
import { X, UserRound } from 'lucide-react'
import { Avatar, AvatarFallback } from '@renderer/components/ui/avatar'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import SkinManager from './SkinManager'
import MicrosoftAccount from './MicrosoftAccount'
export default function Account({
  state,
  onClose
}: {
  state: LauncherState
  onClose: () => void
}): React.JSX.Element {
  const [mode, setMode] = useState(state.third ? 'third' : state.microsoft ? 'ms' : 'local'),
    [name, setName] = useState(state.username),
    [provider, setProvider] = useState<'authlib' | 'nide'>(state.third?.provider ?? 'authlib'),
    [server, setServer] = useState(state.third?.server || ''),
    [user, setUser] = useState(''),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [savedThird, setSavedThird] = useState(state.third)
  const choseTab = useRef(false)
  useEffect(() => {
    let live = true
    window.api
      .savedThird()
      .then((id) => {
        if (live) setSavedThird(id)
      })
      .catch((e) => {
        if (live) setError(String(e))
      })
    if (state.selected)
      window.api
        .getLaunchSettings(state.settings.gameDir, state.selected)
        .then((data) => {
          if (!live || choseTab.current) return
          const auth = { ...data.inherited, ...data.values }
          if (auth.loginMode === 'authlib' || auth.loginMode === 'nide') {
            setMode('third')
            setProvider(auth.loginMode)
            setServer(auth.authServer || '')
          } else if (auth.loginMode === 'microsoft') setMode('ms')
          else if (auth.loginMode === 'offline') setMode('local')
        })
        .catch((e) => {
          if (live) setError(String(e))
        })
    return () => {
      live = false
    }
  }, [state.selected, state.settings.gameDir])
  async function run(action: () => Promise<void>, exit = false): Promise<void> {
    setBusy(true)
    setError('')
    try {
      await action()
      if (exit) onClose()
    } catch (e) {
      setError(String(e).replace(/^Error: Error invoking remote method '[^']+': Error: /, ''))
    } finally {
      setBusy(false)
      setPassword('')
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent showCloseButton={false} className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="flex-row items-center gap-3">
          <Avatar>
            <AvatarFallback>
              <UserRound />
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <DialogTitle>玩家账户</DialogTitle>
            <DialogDescription>
              {state.third?.name || state.microsoft || state.username} ·{' '}
              {state.third ? '第三方账户' : state.microsoft ? '微软账户' : '离线账户'}
            </DialogDescription>
          </div>
          <DialogClose render={<Button size="icon-sm" variant="ghost" aria-label="关闭" />}>
            <X />
          </DialogClose>
        </DialogHeader>
        <Tabs
          value={mode}
          onValueChange={(key) => {
            choseTab.current = true
            setMode(String(key))
            setError('')
          }}
          className="gap-4"
        >
          <TabsList aria-label="账户类型">
            {[
              ['local', '离线'],
              ['ms', '微软'],
              ['third', '第三方'],
              ['skin', '皮肤']
            ].map(([k, t]) => (
              <TabsTrigger key={k} value={k} disabled={busy}>
                {t}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value={mode}>
            {mode === 'skin' ? (
              <SkinManager online={!!state.microsoft} third={!!state.third} />
            ) : mode === 'ms' ? (
              <MicrosoftAccount state={state} busy={busy} run={run} onClose={onClose} />
            ) : mode === 'third' ? (
              <Card>
                <CardContent>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      void run(() => window.api.thirdLogin(provider, server, user, password), true)
                    }}
                  >
                    <FieldGroup>
                      {savedThird && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span>
                            {savedThird.name} ·{' '}
                            {savedThird.provider === 'nide' ? '统一通行证' : 'Authlib'}
                          </span>
                          <Button
                            disabled={busy}
                            type="button"
                            onClick={() => void run(() => window.api.useThird(), true)}
                            variant="outline"
                          >
                            使用保存的角色
                          </Button>
                        </div>
                      )}
                      <Field>
                        <FieldLabel htmlFor="account-provider">认证类型</FieldLabel>
                        <NativeSelect
                          value={provider}
                          onChange={(e) => {
                            setProvider(e.target.value as typeof provider)
                            setServer('')
                          }}
                          id="account-provider"
                          className="max-w-full"
                        >
                          <NativeSelectOption value="authlib">
                            Authlib Injector / LittleSkin
                          </NativeSelectOption>
                          <NativeSelectOption value="nide">统一通行证</NativeSelectOption>
                        </NativeSelect>
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="account-server">
                          {provider === 'nide' ? '服务器 ID' : '认证服务器地址'}
                        </FieldLabel>
                        <Input
                          required
                          placeholder={
                            provider === 'nide'
                              ? '32 位服务器 ID'
                              : 'https://littleskin.cn/api/yggdrasil'
                          }
                          value={server}
                          onChange={(e) => setServer(e.target.value)}
                          id="account-server"
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="account-user">此服务的用户名或邮箱</FieldLabel>
                        <Input
                          autoComplete="username"
                          required
                          value={user}
                          onChange={(e) => setUser(e.target.value)}
                          id="account-user"
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="account-password">密码</FieldLabel>
                        <Input
                          type="password"
                          autoComplete="current-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          id="account-password"
                        />
                      </Field>
                      <Button disabled={busy} type="submit">
                        登录此服务器
                      </Button>
                      {savedThird && (
                        <Button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await window.api.forgetThird()
                              setSavedThird(null)
                            })
                          }
                          variant="outline"
                        >
                          退出第三方账户
                        </Button>
                      )}
                    </FieldGroup>
                  </form>
                </CardContent>
              </Card>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void run(() => window.api.setUsername(name), true)
                }}
              >
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="account-name">角色名称</FieldLabel>
                    <Input
                      minLength={3}
                      maxLength={16}
                      pattern="[a-zA-Z0-9_]{3,16}"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      id="account-name"
                    />
                  </Field>
                  <div className="flex justify-end gap-2">
                    <Button disabled={busy} type="submit">
                      保存角色
                    </Button>
                  </div>
                </FieldGroup>
              </form>
            )}
          </TabsContent>
        </Tabs>
        {busy && mode !== 'ms' && (
          <Alert role="status">
            <AlertDescription>正在处理…</AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </DialogContent>
    </Dialog>
  )
}
