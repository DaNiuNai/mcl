import { useEffect, useState } from 'react'
import type {
  AddonKind,
  ComponentBuild,
  ComponentKind,
  ComponentSelection,
  LoaderFamily
} from '../../../shared/components'
import type { componentsApi } from '../../../preload/components-api'
import './ComponentInstaller.css'

const families: Record<LoaderFamily, string> = {
  vanilla: '原版',
  forge: 'Forge',
  neoforge: 'NeoForge',
  fabric: 'Fabric',
  quilt: 'Quilt',
  liteloader: 'LiteLoader'
}
type OptionalPart = AddonKind | 'liteAddon'
const names: Record<OptionalPart, string> = {
  liteAddon: 'LiteLoader',
  fabricApi: 'Fabric API',
  optifine: 'OptiFine',
  optifabric: 'OptiFabric'
}
const api = (): typeof componentsApi => window.api as typeof window.api & typeof componentsApi
const errorMessage = (e: unknown): string =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    ''
  )
function BuildSelect({
  kind,
  game,
  value,
  change,
  optional = false
}: {
  kind: ComponentKind
  game: string
  value: string
  change: (v: string) => void
  optional?: boolean
}): React.JSX.Element {
  const [response, setResponse] = useState<{ builds?: ComponentBuild[]; error?: string }>({})
  const [retry, setRetry] = useState(0)
  const [localError, setLocalError] = useState('')
  useEffect(() => {
    let live = true
    api()
      .componentVersions(game, kind)
      .then(
        (builds) => {
          if (live) setResponse({ builds })
        },
        (error) => {
          if (live) setResponse({ error: errorMessage(error) })
        }
      )
    return () => {
      live = false
    }
  }, [game, kind, retry])
  const builds = response.builds ?? []
  const local = ['forge', 'neoforge', 'optifine', 'optifabric', 'liteloader'].includes(kind)
  const label = kind in names ? names[kind as AddonKind] : families[kind as LoaderFamily]
  const unknown = value && !builds.some((b) => b.id === value)
  return (
    <div className="ci-build">
      <label>
        <span>{label} 版本</span>
        <select value={value} onChange={(e) => change(e.target.value)}>
          <option value="">
            {optional
              ? '不安装'
              : response.error
                ? '请选择其他来源'
                : response.builds
                  ? builds.length
                    ? '选择版本'
                    : '此游戏版本暂无可选构建'
                  : '正在读取版本…'}
          </option>
          {unknown && (
            <option value={value}>
              {value.startsWith('local:') ? value.split(':').slice(2).join(':') : value}
            </option>
          )}
          {builds.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
              {b.recommended ? ' · 稳定 / 推荐' : ''}
              {b.note ? ' · ' + b.note : ''}
            </option>
          ))}
        </select>
      </label>
      {local && (
        <button
          type="button"
          className="dl-button"
          onClick={async () => {
            try {
              const picked = await api().componentFile(kind, game)
              if (picked) change(picked.token)
              setLocalError('')
            } catch (error) {
              setLocalError(errorMessage(error))
            }
          }}
        >
          选择本地 JAR
        </button>
      )}
      {response.error && (
        <p className="ci-error">
          {response.error}{' '}
          <button type="button" className="dl-back" onClick={() => setRetry(retry + 1)}>
            重试
          </button>
        </p>
      )}
      {localError && <p className="ci-error">{localError}</p>}
    </div>
  )
}
export default function ComponentInstaller({
  game,
  initial,
  busy = false,
  installed = false
}: {
  game: string
  initial?: ComponentSelection
  busy?: boolean
  installed?: boolean
}): React.JSX.Element {
  const [form, setForm] = useState<ComponentSelection>(
    initial ?? { game, name: '', loader: 'vanilla', build: '' }
  )
  const [addons, setAddons] = useState<OptionalPart[]>(
    (['fabricApi', 'optifine', 'optifabric', 'liteAddon'] as const).filter((k) => !!initial?.[k])
  )
  const [working, setWorking] = useState('')
  const [feedback, setFeedback] = useState('')
  const [failed, setFailed] = useState(false)
  const [changes, setChanges] = useState('')
  const set = <K extends keyof ComponentSelection>(key: K, value: ComponentSelection[K]): void => {
    setForm((f) => ({ ...f, [key]: value }))
    setFeedback('')
  }
  const allowed: OptionalPart[] = []
  if (form.loader === 'forge') allowed.push('liteAddon')
  if (form.loader === 'fabric' || form.loader === 'quilt') allowed.push('fabricApi')
  if (['vanilla', 'forge', 'fabric', 'liteloader'].includes(form.loader)) allowed.push('optifine')
  if (form.loader === 'fabric') allowed.push('optifabric')
  const changeLoader = (loader: LoaderFamily): void => {
    setForm((f) => ({
      ...f,
      loader,
      build: '',
      liteAddon: undefined,
      fabricApi: undefined,
      optifine: undefined,
      optifabric: undefined
    }))
    setAddons([])
    setFeedback('')
  }
  const toggle = (key: OptionalPart): void => {
    setFeedback('')
    if (addons.includes(key)) {
      setAddons(addons.filter((k) => k !== key))
      set(key, undefined)
    } else setAddons([...addons, key])
  }
  async function action(key: string, fn: () => Promise<string | void>): Promise<void> {
    setWorking(key)
    setFailed(false)
    setFeedback('')
    try {
      const result = await fn()
      if (result) setFeedback(result)
    } catch (error) {
      setFailed(true)
      setFeedback(errorMessage(error))
    } finally {
      setWorking('')
    }
  }
  const incomplete = (form.loader !== 'vanilla' && !form.build) || addons.some((a) => !form[a])
  return (
    <div className="ci-stack">
      <section className="dl-panel ci-card">
        <h3>{initial ? '修改实例组件' : '安装配置'}</h3>
        <fieldset disabled={busy || !!working}>
          <label className="ci-name">
            <span>实例名称</span>
            <input
              value={form.name}
              disabled={!!initial}
              maxLength={100}
              placeholder="使用版本和加载器名称"
              onChange={(e) => set('name', e.target.value)}
            />
          </label>
          <div className="ci-group">
            <span>模组加载器</span>
            <div className="ci-families">
              {(Object.keys(families) as LoaderFamily[]).map((k) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={form.loader === k}
                  onClick={() => changeLoader(k)}
                >
                  {families[k]}
                </button>
              ))}
            </div>
          </div>
          {form.loader !== 'vanilla' && (
            <BuildSelect
              key={form.loader + game}
              game={game}
              kind={form.loader}
              value={form.build}
              change={(v) => set('build', v)}
            />
          )}
          {!!allowed.length && (
            <div className="ci-group">
              <span>附加组件</span>
              <div className="ci-addons">
                {allowed.map((key) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={addons.includes(key)}
                      onChange={() => toggle(key)}
                    />
                    {names[key]}
                  </label>
                ))}
              </div>
            </div>
          )}
          {allowed
            .filter((k) => addons.includes(k))
            .map((k) => (
              <BuildSelect
                key={k + game}
                kind={k === 'liteAddon' ? 'liteloader' : k}
                game={game}
                value={form[k] ?? ''}
                change={(v) => set(k, v)}
              />
            ))}
          <button
            type="button"
            className="dl-primary"
            disabled={incomplete}
            onClick={() =>
              void action('apply', async () => {
                await api().applyComponents(form)
                return '组件任务已完成。'
              })
            }
          >
            {working === 'apply'
              ? '正在配置…'
              : initial
                ? '应用组件更改'
                : installed && !form.name && form.loader === 'vanilla' && !addons.length
                  ? '校验并修复原版文件'
                  : '开始安装'}
          </button>
        </fieldset>
      </section>
      {!initial && (
        <section className="dl-panel ci-card">
          <h3>版本文件</h3>
          <div className="ci-files">
            {(['client', 'server'] as const).map((kind) => (
              <button
                key={kind}
                className="dl-button"
                disabled={busy || !!working}
                onClick={() =>
                  void action(kind, async () => {
                    const path = await api().saveGameJar(game, kind)
                    return path ? '已保存到 ' + path : undefined
                  })
                }
              >
                保存{kind === 'client' ? '客户端' : '服务端'} JAR
              </button>
            ))}
            <button
              className="dl-button"
              disabled={!!working}
              onClick={() =>
                void action('changelog', async () => {
                  setChanges(changes ? '' : await api().gameChangelog(game))
                })
              }
            >
              {changes ? '收起更新日志' : '查看更新日志'}
            </button>
          </div>
          <button
            type="button"
            className="dl-back"
            onClick={() => void action('wiki', () => api().gameWiki(game))}
          >
            中文版本记录 ↗
          </button>
          {changes && <pre className="ci-notes">{changes}</pre>}
        </section>
      )}
      {feedback && (
        <p className={failed ? 'ci-error' : 'ci-feedback'} role={failed ? 'alert' : 'status'}>
          {feedback}
        </p>
      )}
    </div>
  )
}

export function ModifyComponents({
  id,
  busy = false
}: {
  id: string
  busy?: boolean
}): React.JSX.Element {
  const [state, setState] = useState<{ id: string; setup?: ComponentSelection; error?: string }>()
  useEffect(() => {
    let active = true
    api()
      .componentSetup(id)
      .then(
        (setup) => {
          if (active) setState({ id, setup })
        },
        (e) => {
          if (active) setState({ id, error: errorMessage(e) })
        }
      )
    return () => {
      active = false
    }
  }, [id])
  if (state?.id !== id) return <p>正在读取实例组件…</p>
  if (!state.setup) return <p className="ci-error">{state.error}</p>
  return <ComponentInstaller key={id} game={state.setup.game} initial={state.setup} busy={busy} />
}
