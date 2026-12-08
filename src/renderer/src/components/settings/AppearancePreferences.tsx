import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel } from '@renderer/components/ui/field'
import { Input } from '@renderer/components/ui/input'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Slider } from '@renderer/components/ui/slider'
import { Card, CardHeader, CardTitle, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { useEffect, useState } from 'react'
import { appearanceDefaults, type Appearance } from '@shared/desktop'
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
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>启动台与媒体</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="appearance-preferences-a-title">窗口标题</FieldLabel>
          <Input
            value={a.title}
            maxLength={60}
            onChange={(e) => setA({ ...a, title: e.target.value })}
            onBlur={() => void apply({ title: a.title })}
            id="appearance-preferences-a-title"
          />
        </Field>
        {(
          [
            ['background', '背景图片'],
            ['music', '背景音乐'],
            ['homeFile', '本地主页（JSON / XAML）']
          ] as const
        ).map(([k, t]) => (
          <div key={k} className="flex flex-wrap items-center gap-2">
            <span>
              {t}
              {a[k] ? ' · 已设置' : ''}
            </span>
            <Button onClick={() => void pick(k)} variant="outline">
              选择文件
            </Button>
            {a[k] && (
              <Button onClick={() => void apply({ [k]: '' })} variant="outline">
                清除
              </Button>
            )}
          </div>
        ))}
        {a.music && (
          <Field>
            <FieldLabel id="music-volume">音乐音量</FieldLabel>
            <Slider
              aria-labelledby="music-volume"
              min={0}
              max={1}
              step={0.05}
              value={[a.volume]}
              onValueChange={(value) =>
                setA({ ...a, volume: Array.isArray(value) ? value[0] : value })
              }
              onValueCommitted={(value) =>
                void apply({ volume: Array.isArray(value) ? value[0] : value })
              }
            />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="appearance-preferences-a-home-url">在线主页地址</FieldLabel>
          <Input
            type="url"
            placeholder="https://…"
            value={a.homeUrl}
            onChange={(e) => setA({ ...a, homeUrl: e.target.value })}
            id="appearance-preferences-a-home-url"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <FieldLabel className="w-fit font-normal">
            <Checkbox
              checked={a.useRemote}
              onCheckedChange={(checked) => void apply({ useRemote: checked, homeUrl: a.homeUrl })}
            />{' '}
            使用在线主页
          </FieldLabel>
          <Button onClick={() => void apply({ homeUrl: a.homeUrl })} variant="outline">
            保存地址
          </Button>
          <Button
            onClick={() => void window.api.homeExample().catch((e) => setError(String(e)))}
            variant="outline"
          >
            导出主页示例
          </Button>
        </div>
        <h3 className="text-sm font-semibold">隐藏功能入口</h3>
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries({
            versions: '版本管理',
            downloads: '下载中心',
            multiplayer: '多人联机',
            tasks: '任务中心',
            more: '更多'
          }).map(([k, label]) => (
            <FieldLabel key={k} className="w-fit font-normal">
              <Checkbox
                checked={a.hidden.includes(k)}
                onCheckedChange={(checked) =>
                  void apply({
                    hidden: checked ? [...a.hidden, k] : a.hidden.filter((x) => x !== k)
                  })
                }
              />{' '}
              {label}
            </FieldLabel>
          ))}
        </div>
        {error && (
          <Alert role="status">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
