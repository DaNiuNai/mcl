import { useEffect, useState } from 'react'
import '@renderer/assets/styles/resources.css'
import type { PackExportOptions, PackExportItem } from '@shared/catalog'
export default function PackExport({ versionId }: { versionId: string }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <section className="prefs-card">
      <button
        className="prefs-button"
        disabled={!versionId}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? '收起导出选项' : '导出整合包'}
      </button>
      {open && <Editor key={versionId} id={versionId} />}
    </section>
  )
}
function Editor({ id }: { id: string }): React.JSX.Element {
  const [items, setItems] = useState<PackExportItem[]>()
  const [options, setOptions] = useState<PackExportOptions>({
    name: id,
    version: '1.0',
    summary: '',
    bundle: false,
    files: []
  })
  const [shared, setShared] = useState(false)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  useEffect(() => {
    let alive = true
    Promise.all([window.api.exportableFiles(id), window.api.exportSharesRoot(id)]).then(
      ([files, usesShared]) => {
        if (alive) {
          setItems(files)
          setShared(usesShared)
          setOptions((v) => ({
            ...v,
            files: usesShared
              ? []
              : files
                  .filter((f) => !f.path.startsWith('saves/') && f.path !== 'servers.dat')
                  .map((f) => f.path)
          }))
        }
      },
      (e) => {
        if (alive) setStatus(e.message)
      }
    )
    return () => {
      alive = false
    }
  }, [id])
  const selected = new Set(options.files)
  const groups = Map.groupBy(
    (items ?? []).filter((f) => f.path.toLowerCase().includes(query.toLowerCase())),
    (f) => f.path.split('/')[0]
  )
  function select(paths: string[], value: boolean): void {
    for (const path of paths)
      if (value) selected.add(path)
      else selected.delete(path)
    setOptions({ ...options, files: [...selected] })
  }
  async function run(action: 'export' | 'load' | 'save'): Promise<void> {
    setBusy(true)
    setStatus('')
    try {
      if (action === 'export') {
        if (await window.api.exportInstancePack(id, options)) setStatus('整合包已导出。')
      } else if (action === 'save') await window.api.packPreset(options)
      else {
        const preset = await window.api.packPreset()
        if (preset) {
          const allowed = new Set(items?.map((f) => f.path))
          setOptions({ ...preset, files: preset.files.filter((p) => allowed.has(p)) })
        }
      }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <fieldset disabled={busy || !items} className="pack-export">
      <small>导出范围包括游戏配置、模组、资源包和勾选的存档。OptiFine 安装器不随包分发。</small>
      {shared && <p>此实例与其他实例共用游戏目录，请勾选本次要导出的文件。</p>}
      <div className="pack-fields">
        <label>
          整合包名称
          <input
            value={options.name}
            maxLength={100}
            onChange={(e) => setOptions({ ...options, name: e.target.value })}
          />
        </label>
        <label>
          版本
          <input
            value={options.version}
            maxLength={80}
            onChange={(e) => setOptions({ ...options, version: e.target.value })}
          />
        </label>
      </div>
      <label>
        简介
        <input
          value={options.summary}
          onChange={(e) => setOptions({ ...options, summary: e.target.value })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={options.bundle}
          onChange={(e) => setOptions({ ...options, bundle: e.target.checked })}
        />
        打包本地资源文件（关闭时从 Modrinth 匹配下载信息）
      </label>
      <input
        type="search"
        placeholder="筛选要包含的文件"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="pack-files">
        {[...groups].map(([group, files]) => (
          <details key={group}>
            <summary>
              {group} · {files.length} 项
            </summary>
            <label>
              <input
                type="checkbox"
                checked={files.every((f) => selected.has(f.path))}
                onChange={(e) =>
                  select(
                    files.map((f) => f.path),
                    e.target.checked
                  )
                }
              />
              选择此组
            </label>
            {files.map((f) => (
              <label key={f.path}>
                <input
                  type="checkbox"
                  checked={selected.has(f.path)}
                  onChange={(e) => select([f.path], e.target.checked)}
                />
                {f.path}
              </label>
            ))}
          </details>
        ))}
      </div>
      <div className="lib-tools">
        <button className="prefs-button" onClick={() => void run('load')}>
          读取配置
        </button>
        <button className="prefs-button" onClick={() => void run('save')}>
          保存配置
        </button>
        <button
          className="prefs-button lib-primary"
          disabled={!options.name.trim() || !options.version.trim()}
          onClick={() => void run('export')}
        >
          {busy ? '处理中…' : '导出 .mrpack'}
        </button>
      </div>
      <p role="status">{status || (items ? `已选 ${selected.size} 个文件` : '正在读取实例…')}</p>
    </fieldset>
  )
}
