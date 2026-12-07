import { useEffect, useState } from 'react'
import { networkDefaults, type NetworkConfig } from '../../../shared/desktop'
export default function NetworkPreferences(): React.JSX.Element {
  const [n, setN] = useState(networkDefaults),
    [msg, setMsg] = useState('')
  useEffect(() => {
    window.api
      .getState()
      .then((s) => setN(s.network))
      .catch((e) => setMsg(String(e)))
  }, [])
  return (
    <form
      className="extras-panel"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          await window.api.network(n)
          setMsg('已应用下载设置。')
        } catch (err) {
          setMsg(String(err))
        }
      }}
    >
      <h2>下载源与传输</h2>
      <label>
        游戏文件来源
        <select
          value={n.source}
          onChange={(e) => setN({ ...n, source: e.target.value as NetworkConfig['source'] })}
        >
          <option value="auto">官方优先，连接缓慢时切换 BMCLAPI</option>
          <option value="mirror">BMCLAPI 优先，失败后尝试官方源</option>
          <option value="official">仅使用官方源</option>
        </select>
      </label>
      <label>
        同时下载的文件数
        <input
          type="number"
          min="1"
          max="64"
          required
          value={n.threads}
          onChange={(e) => setN({ ...n, threads: Number(e.target.value) })}
        />
      </label>
      <label>
        下载速度上限（KiB/s，0 为不限速）
        <input
          type="number"
          min="0"
          max="1048576"
          required
          value={n.limitKiB}
          onChange={(e) => setN({ ...n, limitKiB: Number(e.target.value) })}
        />
      </label>
      <label>
        直连与镜像均失败时使用的代理
        <input
          value={n.proxy ?? ''}
          placeholder="系统网络设置"
          onChange={(e) => setN({ ...n, proxy: e.target.value.trim() })}
        />
      </label>
      <button>应用下载设置</button>
      {msg && <p role="status">{msg}</p>}
    </form>
  )
}
