import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Card, CardHeader, CardTitle, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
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
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>文件工具</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <form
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
          className="flex flex-wrap items-center gap-2"
        >
          <Input
            required
            type="url"
            placeholder="文件下载地址"
            aria-label="自定义下载地址"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button disabled={busy} type="submit">
            自定义下载
          </Button>
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void clean(false)} variant="outline">
            检查未使用的背景和音乐
          </Button>
          <Button onClick={() => void clean(true)} variant="outline">
            清理未使用的媒体副本
          </Button>
        </div>
        {msg && (
          <Alert role="status">
            <AlertDescription>{msg}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
