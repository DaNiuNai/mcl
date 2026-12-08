import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Card, CardHeader, CardTitle, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { useEffect, useState } from 'react'
import SkinPreview from './SkinPreview'
import type { SkinModel } from '@shared/desktop'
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
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>{third ? '第三方角色皮肤' : online ? '正版皮肤与披风' : '离线皮肤'}</h3>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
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
          <p className="text-sm leading-relaxed">
            {data?.preview
              ? data.model === 'slim'
                ? '纤细手臂'
                : '经典手臂'
              : '当前角色没有公开皮肤。'}
          </p>
        ) : online ? (
          <>
            <Field>
              <FieldLabel htmlFor="skin-manager-model">皮肤模型</FieldLabel>
              <NativeSelect
                value={model}
                onChange={(e) => setModel(e.target.value)}
                id="skin-manager-model"
                className="max-w-full"
              >
                <NativeSelectOption value="classic">经典</NativeSelectOption>
                <NativeSelectOption value="slim">纤细</NativeSelectOption>
              </NativeSelect>
            </Field>

            <div className="flex flex-wrap items-center gap-2">
              {[
                ['upload', '上传 PNG'],
                ['save', '保存皮肤'],
                ['reset', '恢复默认皮肤']
              ].map(([a, t]) => (
                <Button
                  key={a}
                  disabled={busy}
                  onClick={() => void run(() => window.api.onlineSkin(a, model))}
                  variant="outline"
                >
                  {t}
                </Button>
              ))}
            </div>

            <Field>
              <FieldLabel htmlFor="skin-manager-data">披风</FieldLabel>
              <NativeSelect
                disabled={busy || !data?.profile}
                value={data?.profile?.capes.find((x) => x.state === 'ACTIVE')?.id || ''}
                onChange={(e) => void run(() => window.api.onlineSkin('cape', e.target.value))}
                id="skin-manager-data"
                className="max-w-full"
              >
                <NativeSelectOption value="">不佩戴</NativeSelectOption>
                {data?.profile?.capes.map((c) => (
                  <NativeSelectOption value={c.id} key={c.id}>
                    {c.alias}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </>
        ) : (
          <>
            <ToggleGroup
              aria-label="离线皮肤"
              variant="outline"
              spacing={2}
              disabled={busy}
              value={data?.kind ? [data.kind] : []}
              onValueChange={([next]) => {
                const kind = next ?? data?.kind
                if (kind) void run(() => window.api.offlineSkin(kind, '', localModel))
              }}
            >
              {[
                ['default', '默认'],
                ['steve', 'Steve'],
                ['alex', 'Alex'],
                ['custom', '自定义 PNG']
              ].map(([kind, label]) => (
                <ToggleGroupItem key={kind} value={kind}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <Field>
              <FieldLabel htmlFor="skin-manager-local-model">离线手臂模型</FieldLabel>
              <NativeSelect
                value={localModel}
                disabled={busy}
                onChange={(e) => {
                  const value = e.target.value as SkinModel
                  void run(() => window.api.offlineSkin('model', '', value))
                }}
                id="skin-manager-local-model"
                className="max-w-full"
              >
                <NativeSelectOption value="auto">保留当前角色 UUID</NativeSelectOption>
                <NativeSelectOption value="classic">经典手臂</NativeSelectOption>
                <NativeSelectOption value="slim">纤细手臂</NativeSelectOption>
              </NativeSelect>
            </Field>

            <small className="text-xs text-muted-foreground">
              指定手臂模型可能改变离线角色 UUID，已有存档中的背包和进度可能随之切换。1.6、1.7
              只支持经典模型。
            </small>

            <Field>
              <FieldLabel htmlFor="skin-manager-name">使用正版玩家的公开皮肤</FieldLabel>
              <Input
                placeholder="玩家名"
                value={name}
                maxLength={16}
                onChange={(e) => setName(e.target.value)}
                id="skin-manager-name"
              />
            </Field>

            <Button
              disabled={!name || busy}
              onClick={() => void run(() => window.api.offlineSkin('player', name, localModel))}
              variant="outline"
            >
              应用玩家皮肤
            </Button>
          </>
        )}
        <Button
          disabled={busy}
          onClick={() => {
            if (!third && !online && data?.kind === 'player' && data.player)
              void run(() => window.api.offlineSkin('player', data.player!, localModel))
            else setRevision((x) => x + 1)
          }}
          variant="outline"
        >
          刷新皮肤
        </Button>
        {msg && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{msg}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
