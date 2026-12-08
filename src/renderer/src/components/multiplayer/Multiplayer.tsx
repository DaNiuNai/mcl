import {
  ItemGroup,
  Item,
  ItemMedia,
  ItemContent,
  ItemTitle,
  ItemActions
} from '@renderer/components/ui/item'
import { Check, Search } from 'lucide-react'
import waystone from '@renderer/assets/waystone.png'
import pearl from '@renderer/assets/minecraft/textures/item/ender_pearl.png'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel, FieldGroup } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Card, CardContent, CardTitle, CardHeader, CardAction } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { EmptyDescription } from '@renderer/components/ui/empty'
import { Badge } from '@renderer/components/ui/badge'
import { useState } from 'react'
import type { Server } from '@shared/launcher'
import type { GamePageProps } from '@renderer/navigation'

function ServerList({
  servers,
  saved,
  local,
  busy,
  canJoin,
  onSave,
  onForget,
  onJoin
}: {
  servers: Server[]
  saved: Server[]
  local?: boolean
  busy: boolean
  canJoin: boolean
  onSave: (server: Server) => void
  onForget: (server: Server) => void
  onJoin: (server: Server) => void
}): React.JSX.Element {
  return (
    <ItemGroup role="list" className="min-w-0 divide-y">
      {servers.map((server) => (
        <Item role="listitem" key={server.address} className="py-3">
          <ItemMedia className="size-10 rounded-md bg-muted">
            <img src={local ? pearl : waystone} className="item-sprite" alt="" />
          </ItemMedia>
          <ItemContent className="min-w-0 break-words">
            <ItemTitle>{server.name}</ItemTitle>
            <code className="break-all font-mono text-xs">{server.address}</code>
          </ItemContent>
          <ItemActions className="flex-wrap">
            {local ? (
              saved.some((s) => s.address === server.address) ? (
                <Badge variant="secondary">
                  <Check size={13} aria-hidden="true" />
                  已收藏
                </Badge>
              ) : (
                <Button disabled={busy} onClick={() => onSave(server)} variant="outline">
                  收藏
                </Button>
              )
            ) : (
              <Button
                disabled={busy}
                onClick={() => onForget(server)}
                aria-label={'移除 ' + server.name}
                variant="destructive"
              >
                移除
              </Button>
            )}
            <Button
              disabled={busy || !canJoin}
              title={canJoin ? '使用所选实例启动并加入服务器' : '请先选择游戏实例'}
              onClick={() => onJoin(server)}
              variant="outline"
            >
              加入
            </Button>
          </ItemActions>
        </Item>
      ))}
    </ItemGroup>
  )
}

export default function Multiplayer({
  state,
  onDownloads,
  onLaunch
}: GamePageProps): React.JSX.Element {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [discoveries, setDiscoveries] = useState<Server[] | null>(null)
  const [pending, setPending] = useState('')
  const [outcome, setOutcome] = useState({ text: '', error: false })
  const busy = !!pending
  const available = state.versions.filter((v) => !v.error)
  const canJoin = available.some((v) => v.id === state.selected)

  async function run(action: string, task: () => Promise<void>, message = ''): Promise<void> {
    setPending(action)
    setOutcome({ text: '', error: false })
    try {
      await task()
      if (message) setOutcome({ text: message, error: false })
    } catch (failure) {
      setOutcome({
        text: failure instanceof Error ? failure.message : String(failure),
        error: true
      })
    } finally {
      setPending('')
    }
  }

  function saveNew(): void {
    void run(
      'save',
      async () => {
        await window.api.addServer(name.trim() || address.trim(), address.trim())
        setName('')
        setAddress('')
      },
      '已保存服务器。'
    )
  }

  const listActions = {
    saved: state.servers,
    busy,
    canJoin,
    onSave: (server: Server) =>
      void run(
        'save',
        () => window.api.addServer(server.name, server.address),
        '已收藏局域网服务器。'
      ),
    onForget: (server: Server) =>
      void run('forget', () => window.api.forgetServer(server.address), '已移除服务器。'),
    onJoin: (server: Server) => void run('join', () => onLaunch(server.address))
  }

  return (
    <section aria-label="多人联机" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3">
        {available.length ? (
          <Field>
            <FieldLabel htmlFor="multiplayer-state-selected">联机使用的实例</FieldLabel>
            <NativeSelect
              value={state.selected}
              disabled={busy}
              onChange={(event) =>
                void run('select', () => window.api.selectVersion(event.target.value))
              }
              id="multiplayer-state-selected"
              className="max-w-full"
            >
              {available.map((v) => (
                <NativeSelectOption key={v.id} value={v.id}>
                  {v.id}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-1 break-words">
              <strong>联机需要一个本地实例</strong>
              <small className="text-xs text-muted-foreground">
                安装与服务器版本相符的游戏后即可加入。
              </small>
            </div>
            <Button onClick={onDownloads} variant="outline">
              安装游戏
            </Button>
          </div>
        )}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>添加服务器</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          <form
            onSubmit={(event) => {
              event.preventDefault()
              saveNew()
            }}
          >
            <FieldGroup className="grid items-end gap-3 lg:grid-cols-[1fr_1fr_auto]">
              <Field>
                <FieldLabel htmlFor="multiplayer-name">服务器名称</FieldLabel>
                <Input
                  value={name}
                  maxLength={80}
                  placeholder="自定义名称（可选）"
                  onChange={(event) => setName(event.target.value)}
                  id="multiplayer-name"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="multiplayer-address">服务器地址</FieldLabel>
                <Input
                  value={address}
                  maxLength={259}
                  required
                  placeholder="play.example.com:25565"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(event) => setAddress(event.target.value)}
                  id="multiplayer-address"
                />
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  disabled={busy || !address.trim() || !canJoin}
                  onClick={() => listActions.onJoin({ name, address: address.trim() })}
                  variant="outline"
                >
                  直接加入
                </Button>
                <Button type="submit" disabled={busy || !address.trim()}>
                  保存服务器
                </Button>
              </div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
      {outcome.text && (
        <Alert
          role={outcome.error ? 'alert' : 'status'}
          variant={outcome.error ? 'destructive' : 'default'}
        >
          <AlertDescription>{outcome.text}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              我的服务器 <Badge variant="secondary">{state.servers.length}</Badge>
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          {state.servers.length ? (
            <ServerList servers={state.servers} {...listActions} />
          ) : (
            <EmptyDescription className="py-3">
              还没有保存的服务器。填写地址保存后，可在这里快速加入。
            </EmptyDescription>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>局域网世界</h2>
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            发现同一局域网中已开放的 Minecraft Java 版世界。
          </p>
          <CardAction>
            <Button
              disabled={busy}
              onClick={() =>
                void run('discover', async () => {
                  setDiscoveries(null)
                  setDiscoveries(await window.api.discoverLan())
                })
              }
              variant="outline"
            >
              <Search size={14} aria-hidden="true" />
              {pending === 'discover'
                ? '正在搜索…'
                : discoveries === null
                  ? '搜索世界'
                  : '重新搜索'}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          {pending === 'discover' && (
            <Alert role="status">
              <AlertDescription>正在监听局域网广播…</AlertDescription>
            </Alert>
          )}
          {discoveries &&
            (discoveries.length ? (
              <ServerList servers={discoveries} local {...listActions} />
            ) : (
              <Alert role="status">
                <AlertDescription>
                  未发现局域网世界。请确认主机已在游戏内向局域网开放，并与此设备连接同一网络。
                </AlertDescription>
              </Alert>
            ))}
        </CardContent>
      </Card>
    </section>
  )
}
