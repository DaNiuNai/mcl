import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger
} from '@renderer/components/ui/collapsible'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel, FieldGroup } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Spinner } from '@renderer/components/ui/spinner'
import { Card, CardHeader, CardTitle, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { useEffect, useRef, useState } from 'react'
import type { LauncherState, MicrosoftLoginProgress } from '@shared/launcher'

const stages = {
  request: '正在获取设备代码',
  saved: '正在读取已保存的账户',
  refresh: '正在续期微软授权',
  browser: '等待微软网页授权',
  xbox: '正在验证 Xbox 账户',
  minecraft: '正在登录 Minecraft',
  license: '正在验证 Java 版游戏所有权',
  profile: '正在读取角色档案'
}

export default function MicrosoftAccount({
  state,
  busy,
  run,
  onClose
}: {
  state: LauncherState
  busy: boolean
  run: (action: () => Promise<void>) => Promise<void>
  onClose: () => void
}): React.JSX.Element {
  const [accounts, setAccounts] = useState<{ name: string; uuid: string }[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [client, setClient] = useState(state.clientId)
  const [configure, setConfigure] = useState(!state.clientId)
  const [progress, setProgress] = useState<
    MicrosoftLoginProgress | { stage: 'request' | 'saved' } | null
  >(null)
  const [feedback, setFeedback] = useState('')
  const active = useRef(false)
  const accountId = selected ?? accounts?.find((a) => a.name === state.savedMicrosoft)?.uuid ?? ''

  function openVerification(url: string): void {
    setFeedback('')
    void window.api.openExternal(url).catch(() => {
      if (active.current) setFeedback('浏览器未能打开。请重试，或手动打开上方网址。')
    })
  }

  useEffect(() => {
    let live = true
    window.api
      .msAccounts()
      .then((list) => {
        if (live) setAccounts(list)
      })
      .catch(() => {
        if (live) setFeedback('无法读取已保存的账户，请重新打开账户页。')
      })
    const off = window.api.onMicrosoftLogin((next) => {
      if (!active.current) return
      setProgress(next)
      setFeedback('')
      if (next.stage === 'browser') openVerification(next.url)
    })
    return () => {
      live = false
      off()
      if (active.current) {
        active.current = false
        void window.api.cancelLogin()
      }
    }
  }, [])

  async function signIn(): Promise<void> {
    active.current = true
    setFeedback('')
    setProgress({ stage: accountId ? 'saved' : 'request' })
    try {
      const success = accountId
        ? await window.api.switchMs(accountId)
        : await window.api.login(client.trim())
      if (success && active.current) onClose()
    } finally {
      active.current = false
      setProgress(null)
      setFeedback('')
    }
  }

  if (progress) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h3 role="status">{stages[progress.stage]}</h3>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          {progress.stage === 'browser' ? (
            <div className="grid gap-3 rounded-lg bg-muted p-4 [&>strong]:font-mono [&>strong]:text-2xl [&>strong]:tracking-wider">
              <p className="text-sm leading-relaxed">
                在微软验证页输入设备代码，登录拥有 Minecraft 的账户。
              </p>
              <strong>{progress.code}</strong>
              <small className="text-xs text-muted-foreground">
                {progress.copied ? '代码已自动复制' : '可手动复制代码'} · 有效至{' '}
                {new Date(progress.expiresAt).toLocaleTimeString('zh-CN', {
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </small>
              <p className="text-sm leading-relaxed">
                也可以在其他设备打开 <span className="break-all font-mono">{progress.url}</span>{' '}
                完成授权。
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => openVerification(progress.url)} variant="outline">
                  重新打开验证页
                </Button>
                <Button
                  onClick={() =>
                    void navigator.clipboard.writeText(progress.code).then(
                      () => setFeedback('设备代码已复制。'),
                      () => setFeedback('复制失败，请选中上方代码手动复制。')
                    )
                  }
                  variant="outline"
                >
                  复制代码
                </Button>
              </div>
            </div>
          ) : (
            <Spinner aria-label={stages[progress.stage]} role="status" />
          )}
          {feedback && (
            <Alert role="status">
              <AlertDescription>{feedback}</AlertDescription>
            </Alert>
          )}
          <Button
            onClick={() =>
              void window.api.cancelLogin().catch(() => setFeedback('取消失败，请重试。'))
            }
            variant="outline"
          >
            取消登录
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardContent>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (busy) return
            void run(signIn)
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="microsoft-account-account-id">微软账户</FieldLabel>
              <NativeSelect
                disabled={busy || accounts === null}
                value={accountId}
                onChange={(e) => {
                  setSelected(e.target.value)
                  setFeedback('')
                }}
                id="microsoft-account-account-id"
                className="max-w-full"
              >
                <NativeSelectOption value="">添加新账户</NativeSelectOption>
                {accounts?.map((a) => (
                  <NativeSelectOption key={a.uuid} value={a.uuid}>
                    {a.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            {!accountId && (
              <>
                <Collapsible open={configure} onOpenChange={setConfigure}>
                  <CollapsibleTrigger disabled={busy} render={<Button variant="ghost" />}>
                    登录应用设置
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-3">
                    <Field>
                      <FieldLabel htmlFor="microsoft-account-client">微软应用客户端 ID</FieldLabel>
                      <Input
                        value={client}
                        disabled={busy}
                        placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                        onChange={(e) => setClient(e.target.value)}
                        id="microsoft-account-client"
                      />
                      {!state.clientId && (
                        <small className="text-xs text-muted-foreground">
                          此版本尚未配置登录应用。请输入已获准访问 Minecraft 服务的应用 ID。
                        </small>
                      )}
                    </Field>
                  </CollapsibleContent>
                </Collapsible>
              </>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={busy || (!accountId && !client.trim())} type="submit">
                {busy ? '正在处理…' : '登录'}
              </Button>
              {accountId && (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await window.api.removeMs(accountId)
                      setSelected(null)
                      setAccounts(await window.api.msAccounts())
                    })
                  }
                  variant="outline"
                >
                  移除所选账户
                </Button>
              )}
              {state.savedMicrosoft && accounts?.length === 0 && (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => window.api.logout())}
                  variant="outline"
                >
                  清除失效的账户凭据
                </Button>
              )}
            </div>
            {feedback && (
              <Alert role="status">
                <AlertDescription>{feedback}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
