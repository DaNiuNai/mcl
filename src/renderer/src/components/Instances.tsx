import { useEffect, useState } from 'react'
import type { GameVersion, LauncherState } from '../../../shared/launcher'
import { PanelIcon } from './Preferences'
import Icon from './Icon'
import './Library.css'

export interface LibraryProps {
  state: LauncherState
  onDownloads: () => void
  onLaunch: (server?: string) => Promise<void>
}

const versionTypes: Record<string, string> = {
  release: '正式版',
  snapshot: '快照版',
  old_beta: '远古 Beta',
  old_alpha: '远古 Alpha'
}

function versionType(version: GameVersion): string {
  return versionTypes[version.type] || version.type || '自定义'
}

function releaseDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN')
}

function ModManager({
  selected,
  isolated,
  switching
}: {
  selected: string
  isolated: boolean
  switching: boolean
}): React.JSX.Element {
  const [mods, setMods] = useState<string[] | null>(null)
  const [query, setQuery] = useState('')
  const [revision, setRevision] = useState(0)
  const [loadedRevision, setLoadedRevision] = useState(-1)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const blocked = !!busy || switching || revision !== loadedRevision

  useEffect(() => {
    let current = true
    window.api.listMods(selected).then(
      (files) => {
        if (current) {
          setMods(files)
          setLoadedRevision(revision)
        }
      },
      (failure: Error) => {
        if (current) {
          setError(failure.message)
          setLoadedRevision(revision)
        }
      }
    )
    return () => {
      current = false
    }
  }, [revision, selected])

  async function change(name?: string): Promise<void> {
    setBusy(name || 'import')
    setError('')
    try {
      if (name) await window.api.toggleMod(name, selected)
      else await window.api.addMods(selected)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setRevision((value) => value + 1)
      setBusy('')
    }
  }

  const filtered =
    mods?.filter((name) => name.toLowerCase().includes(query.toLowerCase().trim())) || []
  return (
    <section className="prefs-card lib-card" aria-label="模组文件">
      <div className="lib-section-head">
        <div>
          <h2>模组文件</h2>
          <p className="lib-hint">
            {isolated ? '此实例的独立目录' : '所有未隔离实例的共享目录'} ·{' '}
            <code>{isolated ? 'versions/' + selected + '/mods' : 'mods'}</code>
          </p>
        </div>
        <div className="lib-tools">
          <button
            className="prefs-button"
            disabled={blocked}
            onClick={() => {
              setError('')
              setRevision((n) => n + 1)
            }}
          >
            <PanelIcon name="refresh" size={14} />
            刷新
          </button>
          <button
            className="prefs-button lib-primary"
            disabled={blocked}
            onClick={() => void change()}
          >
            {busy === 'import' ? '导入中…' : '导入模组'}
          </button>
        </div>
      </div>
      {!!mods?.length && (
        <label className="prefs-search lib-search">
          <PanelIcon name="search" size={16} />
          <input
            type="search"
            value={query}
            aria-label="筛选模组文件"
            placeholder="按文件名查找模组"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      {error && (
        <p className="prefs-feedback error" role="alert">
          {error}
        </p>
      )}
      {mods === null && !error ? (
        <p className="lib-message">正在读取模组文件…</p>
      ) : filtered.length === 0 && (mods || !error) ? (
        <p className="lib-message">
          {mods?.length
            ? '没有匹配的模组文件。'
            : '目录中还没有模组。可导入与当前游戏版本和加载器兼容的 JAR 文件。'}
        </p>
      ) : (
        <ul className="lib-list">
          {filtered.map((name) => {
            const enabled = !name.toLowerCase().endsWith('.disabled')
            return (
              <li key={name} className="lib-row">
                <span className={'lib-status-dot' + (enabled ? ' active' : '')} />
                <div className="lib-item-copy">
                  <strong>{enabled ? name : name.slice(0, -9)}</strong>
                  <small>{enabled ? '已启用' : '已停用'}</small>
                </div>
                <button
                  role="switch"
                  aria-label={name + ' 启用状态'}
                  aria-checked={enabled}
                  disabled={blocked}
                  className="prefs-switch"
                  onClick={() => void change(name)}
                >
                  <span />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export default function Instances({
  state,
  onDownloads,
  onLaunch
}: LibraryProps): React.JSX.Element {
  const [tab, setTab] = useState<'versions' | 'mods'>('versions')
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const busy = !!pending
  const versions = state.versions.filter(
    (v) => (!type || v.type === type) && v.id.toLowerCase().includes(query.trim().toLowerCase())
  )
  const selected = state.versions.find((v) => v.id === state.selected)

  async function run(action: string, callback: () => Promise<unknown>): Promise<void> {
    setPending(action)
    setError('')
    try {
      await callback()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setPending('')
    }
  }

  function launch(id: string): void {
    void run('launch', async () => {
      if (id !== state.selected) await window.api.selectVersion(id)
      await onLaunch()
    })
  }

  return (
    <section className="prefs-page lib-page" aria-label="实例管理">
      <div className="lib-navigation">
        <nav className="prefs-tabs lib-tabs" aria-label="实例管理分类">
          <button
            aria-current={tab === 'versions' ? 'page' : undefined}
            onClick={() => {
              setTab('versions')
              setError('')
            }}
          >
            本地实例
          </button>
          <button
            aria-current={tab === 'mods' ? 'page' : undefined}
            onClick={() => {
              setTab('mods')
              setError('')
            }}
          >
            模组管理
          </button>
        </nav>
        <button
          className="prefs-link"
          disabled={busy}
          onClick={() => void run('open', () => window.api.openDirectory())}
        >
          <PanelIcon name="folder" size={15} />
          打开游戏目录
        </button>
      </div>
      {error && (
        <p className="prefs-feedback error" role="alert">
          {error}
        </p>
      )}
      {tab === 'versions' ? (
        <section className="prefs-card lib-card">
          <div className="lib-section-head">
            <div>
              <h2>
                已安装的版本 <span className="lib-count">{state.versions.length}</span>
              </h2>
            </div>
            <div className="lib-tools">
              <button
                className="prefs-button"
                disabled={busy}
                onClick={() => void run('refresh', () => window.api.refresh())}
              >
                <PanelIcon name="refresh" size={14} />
                {pending === 'refresh' ? '刷新中…' : '刷新'}
              </button>
              {state.versions.length > 0 && (
                <button className="prefs-button lib-primary" onClick={onDownloads}>
                  安装新版本
                </button>
              )}
            </div>
          </div>
          {state.versions.length > 0 ? (
            <>
              <div className="lib-filter-bar">
                <label className="prefs-search">
                  <PanelIcon name="search" size={16} />
                  <input
                    type="search"
                    aria-label="搜索本地实例"
                    placeholder="搜索实例名称"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <select
                  aria-label="筛选版本类型"
                  value={type}
                  onChange={(event) => setType(event.target.value)}
                >
                  <option value="">全部类型</option>
                  {[...new Set(state.versions.map((v) => v.type))].filter(Boolean).map((t) => (
                    <option key={t} value={t}>
                      {versionTypes[t] || t}
                    </option>
                  ))}
                </select>
              </div>
              <ul className="lib-list">
                {versions.map((v) => (
                  <li className="lib-row" key={v.id}>
                    <span
                      className={'lib-version-icon' + (v.id === state.selected ? ' selected' : '')}
                    >
                      <Icon name="box" size={22} />
                    </span>
                    <div className="lib-item-copy">
                      <strong>{v.id}</strong>
                      <small>
                        {[
                          versionType(v),
                          v.javaMajor && 'Java ' + v.javaMajor,
                          releaseDate(v.releaseTime)
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </div>
                    <div className="lib-tools">
                      {v.id === state.selected ? (
                        <span className="lib-active-label">
                          <PanelIcon name="check" size={13} />
                          已选用
                        </span>
                      ) : (
                        <button
                          className="prefs-button"
                          disabled={busy}
                          onClick={() => void run('select', () => window.api.selectVersion(v.id))}
                        >
                          选用
                        </button>
                      )}
                      <button className="prefs-button" disabled={busy} onClick={() => launch(v.id)}>
                        启动
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {!versions.length && (
                <p className="lib-message">没有匹配的实例。请调整名称或版本类型。</p>
              )}
            </>
          ) : (
            <div className="lib-empty">
              <span className="lib-empty-icon">
                <PanelIcon name="folder" size={26} />
              </span>
              <h3>还没有本地实例</h3>
              <p>安装 Minecraft 版本，或在设置中选择已有的游戏目录。</p>
              <button className="prefs-button lib-primary" onClick={onDownloads}>
                安装游戏版本
              </button>
            </div>
          )}
        </section>
      ) : selected ? (
        <>
          <label className="lib-instance-picker">
            管理实例
            <select
              aria-label="选择要管理的实例"
              value={state.selected}
              disabled={busy}
              onChange={(event) =>
                void run('select', () => window.api.selectVersion(event.target.value))
              }
            >
              {state.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id}
                </option>
              ))}
            </select>
          </label>
          <ModManager
            key={JSON.stringify([
              state.settings.gameDir,
              state.settings.isolated || selected.isolated,
              state.selected
            ])}
            selected={state.selected}
            switching={busy}
            isolated={state.settings.isolated || Boolean(selected.isolated)}
          />
        </>
      ) : (
        <section className="prefs-card lib-empty">
          <h3>先选用一个本地实例</h3>
          <p>安装游戏并选用版本后，即可管理对应的模组目录。</p>
          <button className="prefs-button lib-primary" onClick={onDownloads}>
            前往下载
          </button>
        </section>
      )}
    </section>
  )
}
