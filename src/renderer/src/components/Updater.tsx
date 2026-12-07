import { useEffect, useState } from 'react'
import type { UpdateOptions } from '../../../shared/desktop'
export default function Updater(): React.JSX.Element {
  const [feed, setFeed] = useState(''),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false),
    [available, setAvailable] = useState(false),
    [ready, setReady] = useState(false)
  const [opts, setOpts] = useState<UpdateOptions>({
    startup: 'manual',
    release: false,
    snapshot: false
  })
  useEffect(() => {
    window.api
      .updateApp('info')
      .then((r) => {
        setFeed(r.feed)
        setOpts({ startup: r.startup, release: r.release, snapshot: r.snapshot })
        setMsg(r.message || '当前版本 ' + r.version)
        setAvailable(r.available)
        setReady(r.ready)
      })
      .catch((e) => setMsg(String(e)))
  }, [])
  async function run(action: 'check' | 'download' | 'install' | 'save'): Promise<void> {
    setBusy(true)
    try {
      const r = await window.api.updateApp(action, feed, opts)
      setMsg(r.message)
      setAvailable(r.available)
      setReady(r.ready)
    } catch (e) {
      setMsg(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="extras-panel">
      <h2>更新与通知</h2>
      <label>
        此重构版的 HTTPS 发布源
        <input
          placeholder="https://…/"
          type="url"
          value={feed}
          onChange={(e) => setFeed(e.target.value)}
        />
      </label>
      <label>
        启动器更新
        <select
          value={opts.startup}
          onChange={(e) =>
            setOpts({ ...opts, startup: e.target.value as UpdateOptions['startup'] })
          }
        >
          <option value="manual">手动检查</option>
          <option value="notify">启动时检查并提示</option>
          <option value="download">启动时检查并下载</option>
        </select>
      </label>
      <div className="extras-row">
        <label>
          <input
            type="checkbox"
            checked={opts.release}
            onChange={(e) => setOpts({ ...opts, release: e.target.checked })}
          />{' '}
          Minecraft 正式版更新提示
        </label>
        <label>
          <input
            type="checkbox"
            checked={opts.snapshot}
            onChange={(e) => setOpts({ ...opts, snapshot: e.target.checked })}
          />{' '}
          快照版更新提示
        </label>
      </div>
      <div className="extras-row">
        <button disabled={busy} onClick={() => void run('save')}>
          保存设置
        </button>
        <button disabled={busy || !feed} onClick={() => void run('check')}>
          检查启动器更新
        </button>
        {available && !ready && (
          <button disabled={busy} onClick={() => void run('download')}>
            下载更新
          </button>
        )}
        {ready && (
          <button disabled={busy} onClick={() => void run('install')}>
            重启并安装
          </button>
        )}
      </div>
      <p role="status">{msg}</p>
    </section>
  )
}
