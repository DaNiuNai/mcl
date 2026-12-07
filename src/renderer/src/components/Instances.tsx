import { useState } from 'react'
import type { GameVersion, LauncherState } from '../../../shared/launcher'
import { PanelIcon } from './Preferences'
import Icon from './Icon'
import ModManager from './AdvancedMods'
import InstanceManager, { RootManager } from './InstanceManager'
import { categories } from '../../../shared/instances'
import LaunchPreferences from './LaunchPreferences'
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
  old_alpha: '远古 Alpha',
  error: '损坏的实例'
}

function versionType(version: GameVersion): string {
  return versionTypes[version.type] || version.type || '自定义'
}

function releaseDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN')
}

export default function Instances({
  state,
  onDownloads,
  onLaunch
}: LibraryProps): React.JSX.Element {
  const [tab, setTab] = useState<'versions' | 'mods' | 'settings' | 'roots'>('versions')
  const [detail, setDetail] = useState('')
  const [group, setGroup] = useState('all')
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const busy = !!pending
  const versions = state.versions.filter(
    (v) =>
      (!type || v.type === type) &&
      (group === 'hidden' ? v.category === 'hidden' : v.category !== 'hidden') &&
      (group === 'favorite'
        ? v.favorite
        : group === 'all' ||
          group === 'hidden' ||
          (v.category && v.category !== 'auto'
            ? v.category
            : v.modded
              ? 'modded'
              : v.type === 'release'
                ? 'normal'
                : 'rare') === group) &&
      (v.id + ' ' + (v.description || '')).toLowerCase().includes(query.trim().toLowerCase())
  )
  const managed = state.versions.find((v) => v.id === detail)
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
          {(
            [
              ['versions', '本地实例'],
              ['mods', '模组管理'],
              ['settings', '实例设置'],
              ['roots', '目录列表']
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => {
                setTab(key)
                setError('')
                setDetail('')
              }}
            >
              {label}
            </button>
          ))}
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
      {tab === 'roots' ? (
        <RootManager current={state.settings.gameDir} />
      ) : tab === 'versions' && managed ? (
        <InstanceManager
          key={managed.id}
          root={state.settings.gameDir}
          version={managed}
          close={() => setDetail('')}
          settings={() =>
            void run('select', async () => {
              await window.api.selectVersion(managed.id)
              setDetail('')
              setTab('settings')
            })
          }
        />
      ) : tab === 'versions' ? (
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
                  aria-label="实例分类"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                >
                  <option value="all">全部分类</option>
                  <option value="favorite">收藏夹</option>
                  {Object.entries(categories)
                    .filter(([key]) => key !== 'auto')
                    .map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                </select>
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
                      {v.icon ? (
                        <img className="lib-icon-image" src={v.icon} alt="" />
                      ) : (
                        <Icon name="box" size={22} />
                      )}
                    </span>
                    <div className="lib-item-copy">
                      <strong>
                        {v.favorite ? '★ ' : ''}
                        {v.id}
                      </strong>
                      {v.description && <small>{v.description}</small>}
                      {v.error && <small>{v.error}</small>}
                      <small>
                        {[
                          versionType(v),
                          v.javaMajor ? 'Java ' + v.javaMajor : '',
                          releaseDate(v.releaseTime)
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </div>
                    <div className="lib-tools">
                      <button
                        className="prefs-button"
                        disabled={busy}
                        onClick={() => setDetail(v.id)}
                      >
                        管理
                      </button>
                      {v.id === state.selected ? (
                        <span className="lib-active-label">
                          <PanelIcon name="check" size={13} />
                          已选用
                        </span>
                      ) : (
                        <button
                          className="prefs-button"
                          disabled={busy || Boolean(v.error)}
                          onClick={() => void run('select', () => window.api.selectVersion(v.id))}
                        >
                          选用
                        </button>
                      )}
                      <button
                        className="prefs-button"
                        disabled={busy || Boolean(v.error)}
                        onClick={() => launch(v.id)}
                      >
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
      ) : selected && !selected.error ? (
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
              {state.versions
                .filter((v) => !v.error)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id}
                  </option>
                ))}
            </select>
          </label>
          {tab === 'settings' ? (
            <LaunchPreferences
              key={state.settings.gameDir + state.selected}
              root={state.settings.gameDir}
              id={state.selected}
            />
          ) : (
            <ModManager
              key={JSON.stringify([
                state.settings.gameDir,
                selected.isolated ?? state.settings.isolated,
                state.selected
              ])}
              selected={state.selected}
              switching={busy}
              isolated={selected.isolated ?? state.settings.isolated}
            />
          )}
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
