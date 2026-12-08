import { useEffect, useState } from 'react'
import type { ModLookup } from '@shared/catalog'
import '@renderer/assets/styles/resources.css'
export default function ModManager({
  selected,
  isolated,
  switching
}: {
  selected: string
  isolated: boolean
  switching: boolean
}): React.JSX.Element {
  const [files, setFiles] = useState<string[]>([]),
    [picked, setPicked] = useState<string[]>([]),
    [lookup, setLookup] = useState<ModLookup[]>([])
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let alive = true
    window.api.listMods(selected).then(
      (v) => {
        if (alive) {
          setFiles(v)
          setPicked((p) => p.filter((n) => v.includes(n)))
        }
      },
      (e) => {
        if (alive) setMsg(e.message)
      }
    )
    return () => {
      alive = false
    }
  }, [selected, revision])
  const metadata = new Map(lookup.map((v) => [v.file, v]))
  const visible = files.filter(
    (v) =>
      (v + ' ' + (metadata.get(v)?.title ?? '')).toLowerCase().includes(query.toLowerCase()) &&
      (filter === 'all' ||
        (filter === 'updates'
          ? !!metadata.get(v)?.update
          : filter === 'off'
            ? v.endsWith('.disabled')
            : !v.endsWith('.disabled')))
  )
  async function act(
    action: 'import' | 'lookup' | 'enable' | 'disable' | 'delete' | 'update',
    single?: string
  ): Promise<void> {
    const names = single ? [single] : picked.length ? picked : visible
    setBusy(true)
    setMsg('')
    try {
      if (action === 'import') await window.api.addMods(selected)
      else if (action === 'lookup') {
        const result = await window.api.lookupMods(selected, names)
        setLookup((old) => [...old.filter((v) => !names.includes(v.file)), ...result])
        setMsg(
          `已查询 ${result.length} 个模组，${result.filter((v) => v.update).length} 个有更新。`
        )
      } else {
        await window.api.batchMods(selected, names, action)
        setLookup((old) => old.filter((v) => !names.includes(v.file)))
        setPicked([])
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      setRevision((r) => r + 1)
    }
  }
  const blocked = busy || switching
  return (
    <section className="prefs-card lib-card" aria-label="模组文件">
      <div className="lib-section-head">
        <div>
          <h2>模组文件</h2>
          <p className="lib-hint">
            {isolated ? '此实例的独立目录' : '共享游戏目录'} · {files.length} 个模组
          </p>
        </div>
        <button className="prefs-button" disabled={blocked} onClick={() => void act('import')}>
          导入模组
        </button>
      </div>
      <div className="resource-tools">
        <input
          placeholder="搜索文件或项目名"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">全部模组</option>
          <option value="on">已启用</option>
          <option value="off">已停用</option>
          <option value="updates">可更新</option>
        </select>
        <button
          className="prefs-button"
          disabled={blocked}
          onClick={() => setRevision((v) => v + 1)}
        >
          刷新
        </button>
      </div>
      <div className="resource-tools">
        <label>
          <input
            type="checkbox"
            disabled={blocked || !visible.length}
            checked={visible.length > 0 && visible.every((n) => picked.includes(n))}
            onChange={(e) =>
              setPicked(
                e.target.checked
                  ? [...new Set([...picked, ...visible])]
                  : picked.filter((n) => !visible.includes(n))
              )
            }
          />
          全选
        </label>
        <button
          className="prefs-button"
          disabled={blocked || !(picked.length || visible.length)}
          onClick={() => void act('lookup')}
        >
          查询版本
        </button>
        {(
          [
            ['enable', '启用'],
            ['disable', '停用'],
            ['update', '更新'],
            ['delete', '移入废纸篓']
          ] as const
        ).map(([action, label]) => (
          <button
            key={action}
            className="prefs-button"
            disabled={blocked || !picked.length}
            onClick={() => void act(action)}
          >
            {label}
          </button>
        ))}
      </div>
      {msg && (
        <p role="status" className="prefs-feedback">
          {msg}
        </p>
      )}
      {busy && <p role="status">正在处理…</p>}
      <ul className="lib-list">
        {visible.map((n) => (
          <li key={n} className="lib-row">
            <input
              type="checkbox"
              aria-label={'选择 ' + n}
              checked={picked.includes(n)}
              disabled={blocked}
              onChange={(e) =>
                setPicked(e.target.checked ? [...picked, n] : picked.filter((x) => x !== n))
              }
            />
            <div className="lib-item-copy">
              <strong>{n.replace(/\.disabled$/, '')}</strong>
              <small>
                {metadata.get(n)?.error ||
                  [
                    metadata.get(n)?.title,
                    metadata.get(n)?.current,
                    metadata.get(n)?.update?.name ? '可更新至 ' + metadata.get(n)?.update?.name : ''
                  ]
                    .filter(Boolean)
                    .join(' · ') ||
                  (n.endsWith('.disabled') ? '已停用' : '已启用')}
              </small>
            </div>
            <button
              role="switch"
              aria-checked={!n.endsWith('.disabled')}
              aria-label={n + ' 启用状态'}
              className="prefs-button"
              disabled={blocked}
              onClick={() => void act(n.endsWith('.disabled') ? 'enable' : 'disable', n)}
            >
              {n.endsWith('.disabled') ? '启用' : '停用'}
            </button>
          </li>
        ))}
      </ul>
      {!visible.length && <p className="lib-message">没有符合条件的模组。</p>}
    </section>
  )
}
