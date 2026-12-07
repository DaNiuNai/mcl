import { useEffect, useRef, useState } from 'react'
import type { DevicePrompt, LauncherState } from '../../../shared/launcher'
import Icon, { Avatar } from './Icon'

export default function Account({
  state,
  onClose
}: {
  state: LauncherState
  onClose: () => void
}): React.JSX.Element {
  const [mode, setMode] = useState(state.microsoft ? 'microsoft' : 'local')
  const [name, setName] = useState(state.username)
  const [id, setId] = useState(state.clientId)
  const [prompt, setPrompt] = useState<DevicePrompt | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const modal = dialog.current
    modal?.showModal()
    const off = window.api.onDevice(setPrompt)
    return () => {
      off()
      modal?.close()
    }
  }, [])
  const close = (): void => {
    if (busy) void window.api.cancelLogin()
    onClose()
  }
  async function submit(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      if (mode === 'local') {
        await window.api.setUsername(name)
      } else if (state.savedMicrosoft) await window.api.useMicrosoft()
      else await window.api.login(id.trim())
      onClose()
    } catch (e) {
      setError(
        String(e instanceof Error ? e.message : e).replace(
          /^Error invoking remote method '[^']+': Error: /,
          ''
        )
      )
    } finally {
      setBusy(false)
      setPrompt(null)
    }
  }
  return (
    <dialog
      className="account-dialog"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="card-heading">
        <h2>玩家账户</h2>
        <button className="icon-btn" aria-label="关闭账户窗口" onClick={close}>
          <Icon name="close" size={17} />
        </button>
      </div>
      <div className="account-id">
        <Avatar />
        <div>
          <strong>{state.microsoft || state.username}</strong>
          <small>{state.microsoft ? '微软正版账户' : '本地离线账户'}</small>
        </div>
      </div>
      <div className="segmented">
        {[
          ['local', '离线账户'],
          ['microsoft', '微软账户']
        ].map(([k, label]) => (
          <button
            key={k}
            disabled={busy}
            className={mode === k ? 'chosen' : ''}
            onClick={() => {
              setMode(k)
              setError('')
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        {mode === 'local' ? (
          <label>
            角色名称
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              minLength={3}
              maxLength={16}
              pattern="[a-zA-Z0-9_]{3,16}"
              required
            />
            <small>使用 3–16 位字母、数字或下划线。</small>
          </label>
        ) : state.savedMicrosoft ? (
          <div>
            <p>
              已保存账户 <strong>{state.savedMicrosoft}</strong>
            </p>
            <button
              type="button"
              className="text-btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await window.api.logout()
                  setError('')
                } catch (e) {
                  setError(String(e))
                } finally {
                  setBusy(false)
                }
              }}
            >
              退出微软账户
            </button>
          </div>
        ) : prompt ? (
          <div className="device-prompt">
            <span>在微软验证页面输入设备代码</span>
            <strong>{prompt.code}</strong>
            <button
              type="button"
              className="text-btn"
              onClick={() =>
                void window.api.openExternal(prompt.url).catch((e) => setError(String(e)))
              }
            >
              打开验证页面 <Icon name="external" size={14} />
            </button>
          </div>
        ) : (
          <label>
            微软应用客户端 ID
            <input
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              required
              disabled={busy}
            />
            <small>使用已获 Minecraft API 访问权限并启用设备代码登录的应用 ID。</small>
          </label>
        )}
        {error && (
          <p className="error-msg" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="plain-btn" onClick={close}>
            取消
          </button>
          <button className="primary-btn" disabled={busy}>
            {busy
              ? '等待微软授权…'
              : mode === 'local'
                ? '保存角色'
                : state.savedMicrosoft
                  ? '使用此账户'
                  : '使用设备代码登录'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
