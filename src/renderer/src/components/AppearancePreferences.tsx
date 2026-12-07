import { useEffect, useState } from 'react'
import { appearanceDefaults, type Appearance } from '../../../shared/desktop'
export default function AppearancePreferences(): React.JSX.Element {
  const [a, setA] = useState<Appearance>(appearanceDefaults),
    [error, setError] = useState('')
  useEffect(() => {
    window.api
      .getState()
      .then((s) => setA(s.appearance))
      .catch((e) => setError(String(e)))
  }, [])
  async function apply(patch: Partial<Appearance>): Promise<void> {
    try {
      setA(await window.api.appearance(patch))
      setError('已保存')
    } catch (e) {
      setError(String(e))
    }
  }
  async function pick(kind: 'background' | 'music' | 'homeFile'): Promise<void> {
    try {
      setA(await window.api.chooseContent(kind))
      setError('')
    } catch (e) {
      setError(String(e))
    }
  }
  return (
    <section className="extras-panel">
      <h2>启动台与媒体</h2>
      <label>
        窗口标题
        <input
          value={a.title}
          maxLength={60}
          onChange={(e) => setA({ ...a, title: e.target.value })}
          onBlur={() => void apply({ title: a.title })}
        />
      </label>
      {(
        [
          ['background', '背景图片'],
          ['music', '背景音乐'],
          ['homeFile', '本地主页（JSON / XAML）']
        ] as const
      ).map(([k, t]) => (
        <div className="extras-row" key={k}>
          <span>
            {t}
            {a[k] ? ' · 已设置' : ''}
          </span>
          <button onClick={() => void pick(k)}>选择文件</button>
          {a[k] && <button onClick={() => void apply({ [k]: '' })}>清除</button>}
        </div>
      ))}
      {a.music && (
        <label>
          音乐音量
          <input
            type="range"
            min="0"
            max="1"
            step=".05"
            value={a.volume}
            onChange={(e) => setA({ ...a, volume: +e.target.value })}
            onPointerUp={() => void apply({ volume: a.volume })}
            onKeyUp={() => void apply({ volume: a.volume })}
          />
        </label>
      )}
      <label>
        在线主页地址
        <input
          type="url"
          placeholder="https://…"
          value={a.homeUrl}
          onChange={(e) => setA({ ...a, homeUrl: e.target.value })}
        />
      </label>
      <div className="extras-row">
        <label>
          <input
            type="checkbox"
            checked={a.useRemote}
            onChange={(e) => void apply({ useRemote: e.target.checked, homeUrl: a.homeUrl })}
          />{' '}
          使用在线主页
        </label>
        <button onClick={() => void apply({ homeUrl: a.homeUrl })}>保存地址</button>
        <button onClick={() => void window.api.homeExample().catch((e) => setError(String(e)))}>
          导出主页示例
        </button>
      </div>
      <h3>隐藏功能入口</h3>
      <div className="extras-row">
        {Object.entries({
          versions: '版本管理',
          downloads: '下载中心',
          multiplayer: '多人联机',
          tasks: '任务中心',
          more: '更多'
        }).map(([k, label]) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={a.hidden.includes(k)}
              onChange={(e) =>
                void apply({
                  hidden: e.target.checked ? [...a.hidden, k] : a.hidden.filter((x) => x !== k)
                })
              }
            />{' '}
            {label}
          </label>
        ))}
      </div>
      {error && <p role="status">{error}</p>}
    </section>
  )
}
