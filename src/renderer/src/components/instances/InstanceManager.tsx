import { useEffect, useState } from 'react'
import type { InstanceCategory, InstanceFolder, RootEntry } from '@shared/instances'
import type { GameVersion } from '@shared/launcher'
import PackExport from './PackExport'
import { ModifyComponents } from '@renderer/components/downloads/ComponentInstaller'
import { categories } from '@shared/instances'

const folders: Record<InstanceFolder, string> = {
  version: '版本目录',
  saves: '存档',
  mods: '模组',
  screenshots: '截图',
  resourcepacks: '资源包',
  shaderpacks: '光影包',
  logs: '日志'
}

export function RootManager({ current }: { current: string }): React.JSX.Element {
  const [items, setItems] = useState<RootEntry[]>([])
  const [edit, setEdit] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    window.api.listRoots().then(
      (d) => {
        if (live) setItems(d)
      },
      (e) => {
        if (live) setError(e.message)
      }
    )
    return () => {
      live = false
    }
  }, [current])
  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true)
    setError('')
    try {
      await action()
      setItems(await window.api.listRoots())
      setEdit('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="prefs-card library-management">
      <div className="lib-section-head">
        <h2>游戏目录</h2>
        <button
          className="prefs-button lib-primary"
          disabled={busy}
          onClick={() => void run(window.api.addRoot)}
        >
          添加目录
        </button>
      </div>
      <ul className="lib-list">
        {items.map((r) => (
          <li className="lib-row lib-root-line" key={r.path}>
            <div className="lib-item-copy">
              <strong>{r.name}</strong>
              <code>{r.path}</code>
            </div>
            {edit === r.path ? (
              <form
                className="lib-tools"
                onSubmit={(e) => {
                  e.preventDefault()
                  void run(() => window.api.renameRoot(r.path, name))
                }}
              >
                <input
                  aria-label="目录名称"
                  type="text"
                  maxLength={120}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <button className="prefs-button" disabled={busy}>
                  保存
                </button>
                <button type="button" className="prefs-link" onClick={() => setEdit('')}>
                  取消
                </button>
              </form>
            ) : (
              <div className="lib-tools">
                {r.path === current ? (
                  <span className="lib-active-label">当前目录</span>
                ) : (
                  <button
                    className="prefs-button"
                    disabled={busy}
                    onClick={() => void run(() => window.api.useRoot(r.path))}
                  >
                    切换
                  </button>
                )}
                <button
                  className="prefs-button"
                  disabled={busy}
                  onClick={() => {
                    setEdit(r.path)
                    setName(r.name)
                  }}
                >
                  改名
                </button>
                <button
                  className="prefs-link"
                  disabled={busy || items.length <= 1}
                  onClick={() => void run(() => window.api.forgetRoot(r.path))}
                >
                  从列表移除
                </button>
                <button
                  className="prefs-link lib-forget"
                  disabled={busy || items.length <= 1}
                  onClick={() => void run(() => window.api.trashRoot(r.path))}
                >
                  移入回收站
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p className="prefs-feedback error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

export default function InstanceManager({
  root,
  version,
  close,
  settings
}: {
  root: string
  version: GameVersion
  close: () => void
  settings: () => void
}): React.JSX.Element {
  const [name, setName] = useState(version.id)
  const [editingComponents, setEditingComponents] = useState(false)
  const [description, setDescription] = useState(version.description || '')
  const [category, setCategory] = useState<InstanceCategory>(version.category || 'auto')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function run(action: () => Promise<void>, success = ''): Promise<void> {
    setBusy(true)
    setMessage('')
    try {
      await action()
      setMessage(success)
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const id = version.id
  return (
    <section className="prefs-card library-management">
      <div className="lib-section-head">
        <h2>{id}</h2>
        <button className="prefs-link" onClick={close}>
          返回实例列表
        </button>
      </div>
      {version.error && (
        <p className="prefs-feedback error" role="alert">
          {version.error}
        </p>
      )}
      <div className="lib-tools">
        <button
          className="prefs-button"
          disabled={busy}
          onClick={() =>
            void run(() => window.api.editInstance(root, id, { favorite: !version.favorite }))
          }
        >
          {version.favorite ? '取消收藏' : '加入收藏'}
        </button>
        <button
          className="prefs-button"
          disabled={busy}
          onClick={() => void run(() => window.api.pickInstanceIcon(root, id))}
        >
          更改图标
        </button>
        {version.icon && (
          <button
            className="prefs-link"
            disabled={busy}
            onClick={() => void run(() => window.api.pickInstanceIcon(root, id, true))}
          >
            恢复图标
          </button>
        )}
        {!version.error && (
          <button className="prefs-button" disabled={busy} onClick={settings}>
            实例启动设置
          </button>
        )}
      </div>
      <label className="lib-box-label">
        实例名称
        <input type="text" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
      </label>
      <button
        className="prefs-button"
        disabled={busy || !name.trim() || name.trim() === id}
        onClick={() =>
          void run(async () => {
            await window.api.renameInstance(root, id, name)
            close()
          })
        }
      >
        重命名实例
      </button>
      <label className="lib-box-label">
        描述
        <textarea
          value={description}
          maxLength={500}
          rows={2}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label className="lib-box-label">
        分类
        <select value={category} onChange={(e) => setCategory(e.target.value as InstanceCategory)}>
          {Object.entries(categories).map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <button
        className="prefs-button"
        disabled={
          busy ||
          (description === (version.description || '') && category === (version.category || 'auto'))
        }
        onClick={() =>
          void run(
            () => window.api.editInstance(root, id, { description, category }),
            '已保存描述与分类。'
          )
        }
      >
        保存描述与分类
      </button>
      <div className="lib-section-head">
        <h2>打开目录</h2>
      </div>
      <div className="lib-tools">
        {Object.entries(folders).map(([key, label]) => (
          <button
            className="prefs-button"
            disabled={busy}
            key={key}
            onClick={() =>
              void run(() => window.api.openInstanceFolder(root, id, key as InstanceFolder))
            }
          >
            {label}
          </button>
        ))}
      </div>
      <div className="lib-section-head">
        <h2>版本工具</h2>
      </div>
      <div className="lib-tools">
        <button
          className="prefs-button"
          disabled={busy || Boolean(version.error)}
          onClick={() => void run(() => window.api.exportLaunchScript(root, id))}
        >
          导出启动脚本
        </button>
        <button
          className="prefs-button"
          disabled={busy}
          onClick={() => void run(() => window.api.trashInstance(root, id))}
        >
          将实例移入回收站
        </button>
      </div>
      {!version.error && (
        <>
          <button
            className="prefs-button"
            aria-expanded={editingComponents}
            onClick={() => setEditingComponents((v) => !v)}
          >
            {editingComponents ? '收起组件配置' : '修改已有实例组件'}
          </button>
          {editingComponents && <ModifyComponents id={id} busy={busy} />}
          <PackExport versionId={id} />
        </>
      )}
      {message && (
        <p className="prefs-feedback" role="status">
          {message}
        </p>
      )}
    </section>
  )
}
