import { useState } from 'react'
export default function Toolbox(): React.JSX.Element {
  const [url, setUrl] = useState(''),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false)
  async function clean(remove: boolean): Promise<void> {
    try {
      const r = await window.api.cleanAssets(remove)
      setMsg(
        (remove ? '已清理 ' : '可清理 ') +
          r.count +
          ' 份未使用的自定义媒体，共 ' +
          (r.bytes / 1048576).toFixed(2) +
          ' MiB。'
      )
    } catch (e) {
      setMsg(String(e))
    }
  }
  return (
    <section className="extras-panel">
      <h2>文件工具</h2>
      <form
        className="extras-row"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            if (await window.api.customDownload(url)) setMsg('下载完成。')
          } catch (err) {
            setMsg(String(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <input
          required
          type="url"
          placeholder="文件下载地址"
          aria-label="自定义下载地址"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button disabled={busy}>自定义下载</button>
      </form>
      <div className="extras-row">
        <button onClick={() => void clean(false)}>检查未使用的背景和音乐</button>
        <button onClick={() => void clean(true)}>清理未使用的媒体副本</button>
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  )
}
