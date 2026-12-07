import { useEffect, useRef, useState } from 'react'
import type { LauncherState, MicrosoftLoginProgress } from '../../../shared/launcher'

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
      <section className="extras-panel ms-login">
        <h3 role="status">{stages[progress.stage]}</h3>
        {progress.stage === 'browser' ? (
          <div className="device-prompt">
            <p>在微软验证页输入设备代码，登录拥有 Minecraft 的账户。</p>
            <strong>{progress.code}</strong>
            <small>
              {progress.copied ? '代码已自动复制' : '可手动复制代码'} · 有效至{' '}
              {new Date(progress.expiresAt).toLocaleTimeString('zh-CN', {
                hour: '2-digit',
                minute: '2-digit'
              })}
            </small>
            <p>
              也可以在其他设备打开 <span className="verification-url">{progress.url}</span>{' '}
              完成授权。
            </p>
            <div className="extras-row">
              <button onClick={() => openVerification(progress.url)}>重新打开验证页</button>
              <button
                onClick={() =>
                  void navigator.clipboard.writeText(progress.code).then(
                    () => setFeedback('设备代码已复制。'),
                    () => setFeedback('复制失败，请选中上方代码手动复制。')
                  )
                }
              >
                复制代码
              </button>
            </div>
          </div>
        ) : (
          <progress aria-label={stages[progress.stage]} />
        )}
        {feedback && <p role="status">{feedback}</p>}
        <button
          onClick={() =>
            void window.api.cancelLogin().catch(() => setFeedback('取消失败，请重试。'))
          }
        >
          取消登录
        </button>
      </section>
    )
  }

  return (
    <form
      className="extras-panel ms-login"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        void run(signIn)
      }}
    >
      <label>
        微软账户
        <select
          disabled={busy || accounts === null}
          value={accountId}
          onChange={(e) => {
            setSelected(e.target.value)
            setFeedback('')
          }}
        >
          <option value="">添加新账户</option>
          {accounts?.map((a) => (
            <option key={a.uuid} value={a.uuid}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {!accountId && (
        <>
          <button
            className="ms-config-toggle"
            type="button"
            disabled={busy}
            aria-expanded={configure}
            onClick={() => setConfigure(!configure)}
          >
            登录应用设置
          </button>
          {configure && (
            <label>
              微软应用客户端 ID
              <input
                value={client}
                disabled={busy}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                onChange={(e) => setClient(e.target.value)}
              />
              {!state.clientId && (
                <small>此版本尚未配置登录应用。请输入已获准访问 Minecraft 服务的应用 ID。</small>
              )}
            </label>
          )}
        </>
      )}
      <div className="extras-row">
        <button className="ms-submit" disabled={busy || (!accountId && !client.trim())}>
          {busy ? '正在处理…' : '登录'}
        </button>
        {accountId && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await window.api.removeMs(accountId)
                setSelected(null)
                setAccounts(await window.api.msAccounts())
              })
            }
          >
            移除所选账户
          </button>
        )}
        {state.savedMicrosoft && accounts?.length === 0 && (
          <button type="button" disabled={busy} onClick={() => void run(() => window.api.logout())}>
            清除失效的账户凭据
          </button>
        )}
      </div>
      {feedback && <p role="status">{feedback}</p>}
    </form>
  )
}
