import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Card, CardHeader, CardTitle, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { useEffect, useState } from 'react'
import type { UpdateOptions } from '@shared/desktop'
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
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>更新与通知</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="updater-feed">此重构版的 HTTPS 发布源</FieldLabel>
          <Input
            placeholder="https://…/"
            type="url"
            value={feed}
            onChange={(e) => setFeed(e.target.value)}
            id="updater-feed"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="updater-opts-startup">启动器更新</FieldLabel>
          <NativeSelect
            value={opts.startup}
            onChange={(e) =>
              setOpts({ ...opts, startup: e.target.value as UpdateOptions['startup'] })
            }
            id="updater-opts-startup"
            className="max-w-full"
          >
            <NativeSelectOption value="manual">手动检查</NativeSelectOption>
            <NativeSelectOption value="notify">启动时检查并提示</NativeSelectOption>
            <NativeSelectOption value="download">启动时检查并下载</NativeSelectOption>
          </NativeSelect>
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <FieldLabel className="w-fit font-normal">
            <Checkbox
              checked={opts.release}
              onCheckedChange={(checked) => setOpts({ ...opts, release: checked })}
            />{' '}
            Minecraft 正式版更新提示
          </FieldLabel>
          <FieldLabel className="w-fit font-normal">
            <Checkbox
              checked={opts.snapshot}
              onCheckedChange={(checked) => setOpts({ ...opts, snapshot: checked })}
            />{' '}
            快照版更新提示
          </FieldLabel>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={busy} onClick={() => void run('save')} variant="outline">
            保存设置
          </Button>
          <Button disabled={busy || !feed} onClick={() => void run('check')} variant="outline">
            检查启动器更新
          </Button>
          {available && !ready && (
            <Button disabled={busy} onClick={() => void run('download')} variant="outline">
              下载更新
            </Button>
          )}
          {ready && (
            <Button disabled={busy} onClick={() => void run('install')} variant="outline">
              重启并安装
            </Button>
          )}
        </div>
        <Alert role="status">
          <AlertDescription>{msg}</AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  )
}
