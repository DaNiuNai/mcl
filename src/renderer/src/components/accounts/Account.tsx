import { useEffect, useRef, useState } from 'react'
import type { LauncherState } from '@shared/launcher'
import Icon, { Avatar } from '@renderer/components/common/Icon'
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
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current
    d?.showModal()
    return () => {
      d?.close()
    }
  }, [])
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
    <dialog
      ref={dialog}
      className="account-dialog"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="card-heading">
        <h2>玩家账户</h2>
        <button className="icon-btn" onClick={onClose} aria-label="关闭">
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="account-id">
        <Avatar />
        <div>
          <strong>{state.third?.name || state.microsoft || state.username}</strong>
          <small>{state.third ? '第三方账户' : state.microsoft ? '微软账户' : '离线账户'}</small>
        </div>
      </div>
      <div className="segmented">
        {[
          ['local', '离线'],
          ['ms', '微软'],
          ['third', '第三方'],
          ['skin', '皮肤']
        ].map(([k, t]) => (
          <button
            key={k}
            className={mode === k ? 'chosen' : ''}
            disabled={busy}
            onClick={() => {
              choseTab.current = true
              setMode(k)
              setError('')
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {mode === 'skin' ? (
        <SkinManager online={!!state.microsoft} third={!!state.third} />
      ) : mode === 'ms' ? (
        <MicrosoftAccount state={state} busy={busy} run={run} onClose={onClose} />
      ) : mode === 'third' ? (
        <form
          className="extras-panel"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => window.api.thirdLogin(provider, server, user, password), true)
          }}
        >
          {savedThird && (
            <div className="extras-row">
              <span>
                {savedThird.name} · {savedThird.provider === 'nide' ? '统一通行证' : 'Authlib'}
              </span>
              <button
                disabled={busy}
                type="button"
                onClick={() => void run(() => window.api.useThird(), true)}
              >
                使用保存的角色
              </button>
            </div>
          )}
          <label>
            认证类型
            <select
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value as typeof provider)
                setServer('')
              }}
            >
              <option value="authlib">Authlib Injector / LittleSkin</option>
              <option value="nide">统一通行证</option>
            </select>
          </label>
          <label>
            {provider === 'nide' ? '服务器 ID' : '认证服务器地址'}
            <input
              required
              placeholder={
                provider === 'nide' ? '32 位服务器 ID' : 'https://littleskin.cn/api/yggdrasil'
              }
              value={server}
              onChange={(e) => setServer(e.target.value)}
            />
          </label>
          <label>
            此服务的用户名或邮箱
            <input
              autoComplete="username"
              required
              value={user}
              onChange={(e) => setUser(e.target.value)}
            />
          </label>
          <label>
            密码
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button disabled={busy}>登录此服务器</button>
          {savedThird && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await window.api.forgetThird()
                  setSavedThird(null)
                })
              }
            >
              退出第三方账户
            </button>
          )}
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => window.api.setUsername(name), true)
          }}
        >
          <label>
            角色名称
            <input
              minLength={3}
              maxLength={16}
              pattern="[a-zA-Z0-9_]{3,16}"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="modal-actions">
            <button className="primary-btn" disabled={busy}>
              保存角色
            </button>
          </div>
        </form>
      )}
      {busy && mode !== 'ms' && <p role="status">正在处理…</p>}
      {error && (
        <p className="error-msg" role="alert">
          {error}
        </p>
      )}
    </dialog>
  )
}
