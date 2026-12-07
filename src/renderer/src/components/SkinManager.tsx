import { useEffect, useState } from 'react'
import SkinPreview from './SkinPreview'
import type { SkinModel } from '../../../main/skin-format'
type Data = Awaited<ReturnType<Window['api']['skinStatus']>>
export default function SkinManager({
  online,
  third = false
}: {
  online: boolean
  third?: boolean
}): React.JSX.Element {
  const [data, setData] = useState<Data>(),
    [name, setName] = useState(''),
    [model, setModel] = useState('classic'),
    [localModel, setLocalModel] = useState<SkinModel>('auto'),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let live = true
    window.api
      .skinStatus(online)
      .then((r) => {
        if (live) {
          setData(r)
          setName(r.player || '')
          setLocalModel(r.model || 'auto')
          setModel(
            r.profile?.skins.find((s) => s.state === 'ACTIVE')?.variant?.toLowerCase() === 'slim'
              ? 'slim'
              : 'classic'
          )
          setMsg('')
        }
      })
      .catch((e) => {
        if (live) setMsg(String(e))
      })
    return () => {
      live = false
    }
  }, [online, third, revision])
  async function run(f: () => Promise<void>): Promise<void> {
    setBusy(true)
    setMsg('')
    try {
      await f()
      setRevision((x) => x + 1)
    } catch (e) {
      setMsg(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="extras-panel">
      <h3>{third ? '第三方角色皮肤' : online ? '正版皮肤与披风' : '离线皮肤'}</h3>
      {data?.preview && (
        <SkinPreview
          png={data.preview}
          slim={
            online
              ? data.profile?.skins.find((s) => s.state === 'ACTIVE')?.variant?.toLowerCase() ===
                'slim'
              : data.model === 'slim' || (data.model === 'auto' && data.kind === 'alex')
          }
        />
      )}
      {third ? (
        <p>
          {data?.preview
            ? data.model === 'slim'
              ? '纤细手臂'
              : '经典手臂'
            : '当前角色没有公开皮肤。'}
        </p>
      ) : online ? (
        <>
          <label>
            皮肤模型
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="classic">经典</option>
              <option value="slim">纤细</option>
            </select>
          </label>
          <div className="extras-row">
            {[
              ['upload', '上传 PNG'],
              ['save', '保存皮肤'],
              ['reset', '恢复默认皮肤']
            ].map(([a, t]) => (
              <button
                key={a}
                disabled={busy}
                onClick={() => void run(() => window.api.onlineSkin(a, model))}
              >
                {t}
              </button>
            ))}
          </div>
          <label>
            披风
            <select
              disabled={busy || !data?.profile}
              value={data?.profile?.capes.find((x) => x.state === 'ACTIVE')?.id || ''}
              onChange={(e) => void run(() => window.api.onlineSkin('cape', e.target.value))}
            >
              <option value="">不佩戴</option>
              {data?.profile?.capes.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.alias}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : (
        <>
          <div className="extras-row">
            {[
              ['default', '默认'],
              ['steve', 'Steve'],
              ['alex', 'Alex'],
              ['custom', '自定义 PNG']
            ].map(([k, t]) => (
              <button
                key={k}
                disabled={busy}
                aria-pressed={data?.kind === k}
                onClick={() => void run(() => window.api.offlineSkin(k, '', localModel))}
              >
                {t}
                {data?.kind === k ? ' ✓' : ''}
              </button>
            ))}
          </div>
          <label>
            离线手臂模型
            <select
              value={localModel}
              disabled={busy}
              onChange={(e) => {
                const value = e.target.value as SkinModel
                void run(() => window.api.offlineSkin('model', '', value))
              }}
            >
              <option value="auto">保留当前角色 UUID</option>
              <option value="classic">经典手臂</option>
              <option value="slim">纤细手臂</option>
            </select>
          </label>
          <small>
            指定手臂模型可能改变离线角色 UUID，已有存档中的背包和进度可能随之切换。1.6、1.7
            只支持经典模型。
          </small>
          <label>
            使用正版玩家的公开皮肤
            <input
              placeholder="玩家名"
              value={name}
              maxLength={16}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button
            disabled={!name || busy}
            onClick={() => void run(() => window.api.offlineSkin('player', name, localModel))}
          >
            应用玩家皮肤
          </button>
        </>
      )}
      <button
        disabled={busy}
        onClick={() => {
          if (!third && !online && data?.kind === 'player' && data.player)
            void run(() => window.api.offlineSkin('player', data.player!, localModel))
          else setRevision((x) => x + 1)
        }}
      >
        刷新皮肤
      </button>
      {msg && <p role="alert">{msg}</p>}
    </div>
  )
}
