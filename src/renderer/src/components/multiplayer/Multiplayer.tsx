import { useState } from 'react'
import type { Server } from '@shared/launcher'
import type { GamePageProps } from '@renderer/navigation'
import { PanelIcon } from '@renderer/components/common/Panel'
import Icon from '@renderer/components/common/Icon'
import '@renderer/assets/styles/library.css'

function ServerList({
  servers,
  saved,
  local,
  busy,
  canJoin,
  onSave,
  onForget,
  onJoin
}: {
  servers: Server[]
  saved: Server[]
  local?: boolean
  busy: boolean
  canJoin: boolean
  onSave: (server: Server) => void
  onForget: (server: Server) => void
  onJoin: (server: Server) => void
}): React.JSX.Element {
  return (
    <ul className="lib-list">
      {servers.map((server) => (
        <li className="lib-row" key={server.address}>
          <span className="lib-version-icon">
            <Icon name="network" size={22} />
          </span>
          <div className="lib-item-copy">
            <strong>{server.name}</strong>
            <code>{server.address}</code>
          </div>
          <div className="lib-tools">
            {local ? (
              saved.some((s) => s.address === server.address) ? (
                <span className="lib-active-label">
                  <PanelIcon name="check" size={13} />
                  已收藏
                </span>
              ) : (
                <button className="prefs-button" disabled={busy} onClick={() => onSave(server)}>
                  收藏
                </button>
              )
            ) : (
              <button
                className="prefs-link lib-forget"
                disabled={busy}
                onClick={() => onForget(server)}
                aria-label={'移除 ' + server.name}
              >
                移除
              </button>
            )}
            <button
              className="prefs-button"
              disabled={busy || !canJoin}
              title={canJoin ? '使用所选实例启动并加入服务器' : '请先选择游戏实例'}
              onClick={() => onJoin(server)}
            >
              加入
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}

export default function Multiplayer({
  state,
  onDownloads,
  onLaunch
}: GamePageProps): React.JSX.Element {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [discoveries, setDiscoveries] = useState<Server[] | null>(null)
  const [pending, setPending] = useState('')
  const [outcome, setOutcome] = useState({ text: '', error: false })
  const busy = !!pending
  const available = state.versions.filter((v) => !v.error)
  const canJoin = available.some((v) => v.id === state.selected)

  async function run(action: string, task: () => Promise<void>, message = ''): Promise<void> {
    setPending(action)
    setOutcome({ text: '', error: false })
    try {
      await task()
      if (message) setOutcome({ text: message, error: false })
    } catch (failure) {
      setOutcome({
        text: failure instanceof Error ? failure.message : String(failure),
        error: true
      })
    } finally {
      setPending('')
    }
  }

  function saveNew(): void {
    void run(
      'save',
      async () => {
        await window.api.addServer(name.trim() || address.trim(), address.trim())
        setName('')
        setAddress('')
      },
      '已保存服务器。'
    )
  }

  const listActions = {
    saved: state.servers,
    busy,
    canJoin,
    onSave: (server: Server) =>
      void run(
        'save',
        () => window.api.addServer(server.name, server.address),
        '已收藏局域网服务器。'
      ),
    onForget: (server: Server) =>
      void run('forget', () => window.api.forgetServer(server.address), '已移除服务器。'),
    onJoin: (server: Server) => void run('join', () => onLaunch(server.address))
  }

  return (
    <section className="prefs-page lib-page lib-multiplayer" aria-label="多人联机">
      <div className="lib-connection-context">
        {available.length ? (
          <label className="lib-instance-picker">
            联机使用的实例
            <select
              value={state.selected}
              disabled={busy}
              onChange={(event) =>
                void run('select', () => window.api.selectVersion(event.target.value))
              }
            >
              {available.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="lib-section-head">
            <div className="lib-item-copy">
              <strong>联机需要一个本地实例</strong>
              <small>安装与服务器版本相符的游戏后即可加入。</small>
            </div>
            <button className="prefs-button" onClick={onDownloads}>
              安装游戏
            </button>
          </div>
        )}
      </div>
      <section className="prefs-card lib-card">
        <div className="lib-section-head">
          <h2>添加服务器</h2>
        </div>
        <form
          className="lib-server-form"
          onSubmit={(event) => {
            event.preventDefault()
            saveNew()
          }}
        >
          <label>
            服务器名称
            <input
              value={name}
              maxLength={80}
              placeholder="自定义名称（可选）"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            服务器地址
            <input
              value={address}
              maxLength={259}
              required
              placeholder="play.example.com:25565"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => setAddress(event.target.value)}
            />
          </label>
          <div className="lib-tools">
            <button
              type="button"
              className="prefs-button"
              disabled={busy || !address.trim() || !canJoin}
              onClick={() => listActions.onJoin({ name, address: address.trim() })}
            >
              直接加入
            </button>
            <button
              type="submit"
              className="prefs-button lib-primary"
              disabled={busy || !address.trim()}
            >
              保存服务器
            </button>
          </div>
        </form>
      </section>
      {outcome.text && (
        <p
          className={'prefs-feedback' + (outcome.error ? ' error' : '')}
          role={outcome.error ? 'alert' : 'status'}
        >
          {outcome.text}
        </p>
      )}
      <section className="prefs-card lib-card">
        <div className="lib-section-head">
          <h2>
            我的服务器 <span className="lib-count">{state.servers.length}</span>
          </h2>
        </div>
        {state.servers.length ? (
          <ServerList servers={state.servers} {...listActions} />
        ) : (
          <p className="lib-message">还没有保存的服务器。填写地址保存后，可在这里快速加入。</p>
        )}
      </section>
      <section className="prefs-card lib-card">
        <div className="lib-section-head">
          <div>
            <h2>局域网世界</h2>
            <p className="lib-hint">发现同一局域网中已开放的 Minecraft Java 版世界。</p>
          </div>
          <button
            className="prefs-button"
            disabled={busy}
            onClick={() =>
              void run('discover', async () => {
                setDiscoveries(null)
                setDiscoveries(await window.api.discoverLan())
              })
            }
          >
            <PanelIcon name="search" size={14} />
            {pending === 'discover' ? '正在搜索…' : discoveries === null ? '搜索世界' : '重新搜索'}
          </button>
        </div>
        {pending === 'discover' && (
          <p className="lib-message" role="status">
            正在监听局域网广播…
          </p>
        )}
        {discoveries &&
          (discoveries.length ? (
            <ServerList servers={discoveries} local {...listActions} />
          ) : (
            <p className="lib-message" role="status">
              未发现局域网世界。请确认主机已在游戏内向局域网开放，并与此设备连接同一网络。
            </p>
          ))}
      </section>
    </section>
  )
}
