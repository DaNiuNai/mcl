import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel, FieldGroup } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Card, CardHeader, CardTitle, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { useEffect, useState } from 'react'
import { networkDefaults, type NetworkConfig } from '@shared/desktop'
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
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>下载源与传输</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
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
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="network-preferences-n-source">游戏文件来源</FieldLabel>
              <NativeSelect
                value={n.source}
                onChange={(e) => setN({ ...n, source: e.target.value as NetworkConfig['source'] })}
                id="network-preferences-n-source"
                className="max-w-full"
              >
                <NativeSelectOption value="auto">
                  官方优先，连接缓慢时切换 BMCLAPI
                </NativeSelectOption>
                <NativeSelectOption value="mirror">
                  BMCLAPI 优先，失败后尝试官方源
                </NativeSelectOption>
                <NativeSelectOption value="official">仅使用官方源</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="network-preferences-n-threads">同时下载的文件数</FieldLabel>
              <Input
                type="number"
                min="1"
                max="64"
                required
                value={n.threads}
                onChange={(e) => setN({ ...n, threads: Number(e.target.value) })}
                id="network-preferences-n-threads"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="network-preferences-n-limit-ki-b">
                下载速度上限（KiB/s，0 为不限速）
              </FieldLabel>
              <Input
                type="number"
                min="0"
                max="1048576"
                required
                value={n.limitKiB}
                onChange={(e) => setN({ ...n, limitKiB: Number(e.target.value) })}
                id="network-preferences-n-limit-ki-b"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="network-preferences-n-proxy">
                直连与镜像均失败时使用的代理
              </FieldLabel>
              <Input
                value={n.proxy ?? ''}
                placeholder="系统网络设置"
                onChange={(e) => setN({ ...n, proxy: e.target.value.trim() })}
                id="network-preferences-n-proxy"
              />
            </Field>
            <Button type="submit">应用下载设置</Button>
            {msg && (
              <Alert role="status">
                <AlertDescription>{msg}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
