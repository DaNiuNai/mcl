import { CodeBlockContent, CodeBlock } from '@renderer/components/ui/code-block'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel, FieldSet } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Card, CardHeader, CardTitle, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { useEffect, useState } from 'react'
import type {
  AddonKind,
  ComponentBuild,
  ComponentKind,
  ComponentSelection,
  LoaderFamily
} from '@shared/components'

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
    window.api.componentVersions(game, kind).then(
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
    <div className="grid gap-2">
      <Field>
        <FieldLabel htmlFor={'build-' + kind}>
          <span>{label} 版本</span>
        </FieldLabel>
        <NativeSelect
          value={value}
          onChange={(e) => change(e.target.value)}
          id={'build-' + kind}
          className="max-w-full"
        >
          <NativeSelectOption value="">
            {optional
              ? '不安装'
              : response.error
                ? '请选择其他来源'
                : response.builds
                  ? builds.length
                    ? '选择版本'
                    : '此游戏版本暂无可选构建'
                  : '正在读取版本…'}
          </NativeSelectOption>
          {unknown && (
            <NativeSelectOption value={value}>
              {value.startsWith('local:') ? value.split(':').slice(2).join(':') : value}
            </NativeSelectOption>
          )}
          {builds.map((b) => (
            <NativeSelectOption key={b.id} value={b.id}>
              {b.label}
              {b.recommended ? ' · 稳定 / 推荐' : ''}
              {b.note ? ' · ' + b.note : ''}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      {local && (
        <Button
          type="button"
          onClick={async () => {
            try {
              const picked = await window.api.componentFile(kind, game)
              if (picked) change(picked.token)
              setLocalError('')
            } catch (error) {
              setLocalError(errorMessage(error))
            }
          }}
          variant="outline"
        >
          选择本地 JAR
        </Button>
      )}
      {response.error && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>
            {response.error}{' '}
            <Button
              type="button"
              onClick={() => setRetry(retry + 1)}
              variant="ghost"
              className="w-fit self-start"
            >
              重试
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {localError && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>{localError}</AlertDescription>
        </Alert>
      )}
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
    <div className="flex min-w-0 flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>
            <h3>{initial ? '修改实例组件' : '安装配置'}</h3>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          <FieldSet disabled={busy || !!working}>
            <Field>
              <FieldLabel htmlFor="component-installer-form-name">
                <span>实例名称</span>
              </FieldLabel>
              <Input
                value={form.name}
                disabled={!!initial}
                maxLength={100}
                placeholder="使用版本和加载器名称"
                onChange={(e) => set('name', e.target.value)}
                id="component-installer-form-name"
              />
            </Field>
            <div className="grid gap-2">
              <span>模组加载器</span>
              <ToggleGroup
                disabled={busy || !!working}
                variant="outline"
                aria-label="模组加载器"
                value={[form.loader]}
                onValueChange={(values) => {
                  if (values[0]) {
                    changeLoader(values[0] as LoaderFamily)
                  }
                }}
                className="flex-wrap"
              >
                {(Object.keys(families) as LoaderFamily[]).map((k) => (
                  <ToggleGroupItem key={k} value={k}>
                    {families[k]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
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
              <div className="grid gap-2">
                <span>附加组件</span>
                <div className="grid gap-3">
                  {allowed.map((key) => (
                    <FieldLabel key={key} className="w-fit font-normal">
                      <Checkbox
                        disabled={busy || !!working}
                        checked={addons.includes(key)}
                        onCheckedChange={() => toggle(key)}
                      />
                      {names[key]}
                    </FieldLabel>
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
            <Button
              type="button"
              disabled={incomplete}
              onClick={() =>
                void action('apply', async () => {
                  await window.api.applyComponents(form)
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
            </Button>
          </FieldSet>
        </CardContent>
      </Card>
      {!initial && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h3>版本文件</h3>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {(['client', 'server'] as const).map((kind) => (
                <Button
                  key={kind}
                  disabled={busy || !!working}
                  onClick={() =>
                    void action(kind, async () => {
                      const path = await window.api.saveGameJar(game, kind)
                      return path ? '已保存到 ' + path : undefined
                    })
                  }
                  variant="outline"
                >
                  保存{kind === 'client' ? '客户端' : '服务端'} JAR
                </Button>
              ))}
              <Button
                disabled={!!working}
                onClick={() =>
                  void action('changelog', async () => {
                    setChanges(changes ? '' : await window.api.gameChangelog(game))
                  })
                }
                variant="outline"
              >
                {changes ? '收起更新日志' : '查看更新日志'}
              </Button>
            </div>
            <Button
              type="button"
              onClick={() => void action('wiki', () => window.api.gameWiki(game))}
              variant="ghost"
              className="w-fit self-start"
            >
              中文版本记录 ↗
            </Button>
            {changes && (
              <CodeBlock size="sm">
                <CodeBlockContent wrap className="max-h-80">
                  {changes}
                </CodeBlockContent>
              </CodeBlock>
            )}
          </CardContent>
        </Card>
      )}
      {feedback && (
        <Alert role={failed ? 'alert' : 'status'} variant={failed ? 'destructive' : 'default'}>
          <AlertDescription>{feedback}</AlertDescription>
        </Alert>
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
    window.api.componentSetup(id).then(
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
  if (state?.id !== id) return <p className="text-sm leading-relaxed">正在读取实例组件…</p>
  if (!state.setup)
    return (
      <Alert role="alert" variant="destructive">
        <AlertDescription>{state.error}</AlertDescription>
      </Alert>
    )
  return <ComponentInstaller key={id} game={state.setup.game} initial={state.setup} busy={busy} />
}
