import { ItemGroup, Item, ItemContent, ItemTitle, ItemActions } from '@renderer/components/ui/item'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger
} from '@renderer/components/ui/collapsible'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Textarea } from '@renderer/components/ui/textarea'
import { Card, CardContent, CardTitle, CardHeader, CardAction } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { Badge } from '@renderer/components/ui/badge'
import { useEffect, useState } from 'react'
import type { InstanceCategory, InstanceFolder, RootEntry } from '@shared/instances'
import type { GameVersion } from '@shared/launcher'
import PackExport from './PackExport'
import { ModifyComponents } from '@renderer/components/downloads/ComponentInstaller'
import { categories } from '@shared/instances'

const folders: Record<InstanceFolder, string> = {
  version: '版本目录',
  saves: '存档',
  mods: '模组',
  screenshots: '截图',
  resourcepacks: '资源包',
  shaderpacks: '光影包',
  logs: '日志'
}

export function RootManager({ current }: { current: string }): React.JSX.Element {
  const [items, setItems] = useState<RootEntry[]>([])
  const [edit, setEdit] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    window.api.listRoots().then(
      (d) => {
        if (live) setItems(d)
      },
      (e) => {
        if (live) setError(e.message)
      }
    )
    return () => {
      live = false
    }
  }, [current])
  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true)
    setError('')
    try {
      await action()
      setItems(await window.api.listRoots())
      setEdit('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>游戏目录</h2>
        </CardTitle>
        <CardAction>
          <Button disabled={busy} onClick={() => void run(window.api.addRoot)}>
            添加目录
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <ItemGroup role="list" className="min-w-0 divide-y">
          {items.map((r) => (
            <Item role="listitem" key={r.path} className="py-3">
              <ItemContent className="min-w-0 break-words">
                <ItemTitle>{r.name}</ItemTitle>
                <code className="break-all font-mono text-xs">{r.path}</code>
              </ItemContent>
              {edit === r.path ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void run(() => window.api.renameRoot(r.path, name))
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <Input
                    aria-label="目录名称"
                    type="text"
                    maxLength={120}
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <Button disabled={busy} type="submit">
                    保存
                  </Button>
                  <Button type="button" onClick={() => setEdit('')} variant="ghost">
                    取消
                  </Button>
                </form>
              ) : (
                <ItemActions className="flex-wrap">
                  {r.path === current ? (
                    <Badge variant="secondary">当前目录</Badge>
                  ) : (
                    <Button
                      disabled={busy}
                      onClick={() => void run(() => window.api.useRoot(r.path))}
                      variant="outline"
                    >
                      切换
                    </Button>
                  )}
                  <Button
                    disabled={busy}
                    onClick={() => {
                      setEdit(r.path)
                      setName(r.name)
                    }}
                    variant="outline"
                  >
                    改名
                  </Button>
                  <Button
                    disabled={busy || items.length <= 1}
                    onClick={() => void run(() => window.api.forgetRoot(r.path))}
                    variant="ghost"
                  >
                    从列表移除
                  </Button>
                  <Button
                    disabled={busy || items.length <= 1}
                    onClick={() => void run(() => window.api.trashRoot(r.path))}
                    variant="destructive"
                  >
                    移入回收站
                  </Button>
                </ItemActions>
              )}
            </Item>
          ))}
        </ItemGroup>
        {error && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}

export default function InstanceManager({
  root,
  version,
  close,
  settings
}: {
  root: string
  version: GameVersion
  close: () => void
  settings: () => void
}): React.JSX.Element {
  const [name, setName] = useState(version.id)
  const [editingComponents, setEditingComponents] = useState(false)
  const [description, setDescription] = useState(version.description || '')
  const [category, setCategory] = useState<InstanceCategory>(version.category || 'auto')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function run(action: () => Promise<void>, success = ''): Promise<void> {
    setBusy(true)
    setMessage('')
    try {
      await action()
      setMessage(success)
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const id = version.id
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{id}</h2>
        </CardTitle>
        <CardAction>
          <Button onClick={close} variant="ghost">
            返回实例列表
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        {version.error && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{version.error}</AlertDescription>
          </Alert>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={busy}
            onClick={() =>
              void run(() => window.api.editInstance(root, id, { favorite: !version.favorite }))
            }
            variant="outline"
          >
            {version.favorite ? '取消收藏' : '加入收藏'}
          </Button>
          <Button
            disabled={busy}
            onClick={() => void run(() => window.api.pickInstanceIcon(root, id))}
            variant="outline"
          >
            更改图标
          </Button>
          {version.icon && (
            <Button
              disabled={busy}
              onClick={() => void run(() => window.api.pickInstanceIcon(root, id, true))}
              variant="ghost"
            >
              恢复图标
            </Button>
          )}
          {!version.error && (
            <Button disabled={busy} onClick={settings} variant="outline">
              实例启动设置
            </Button>
          )}
        </div>
        <Field>
          <FieldLabel htmlFor="instance-manager-name">实例名称</FieldLabel>
          <Input
            type="text"
            value={name}
            maxLength={160}
            onChange={(e) => setName(e.target.value)}
            id="instance-manager-name"
          />
        </Field>
        <Button
          disabled={busy || !name.trim() || name.trim() === id}
          onClick={() =>
            void run(async () => {
              await window.api.renameInstance(root, id, name)
              close()
            })
          }
          variant="outline"
        >
          重命名实例
        </Button>
        <Field>
          <FieldLabel htmlFor="instance-manager-description">描述</FieldLabel>
          <Textarea
            value={description}
            maxLength={500}
            rows={2}
            onChange={(e) => setDescription(e.target.value)}
            id="instance-manager-description"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="instance-manager-category">分类</FieldLabel>
          <NativeSelect
            value={category}
            onChange={(e) => setCategory(e.target.value as InstanceCategory)}
            id="instance-manager-category"
            className="max-w-full"
          >
            {Object.entries(categories).map(([v, n]) => (
              <NativeSelectOption key={v} value={v}>
                {n}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Button
          disabled={
            busy ||
            (description === (version.description || '') &&
              category === (version.category || 'auto'))
          }
          onClick={() =>
            void run(
              () => window.api.editInstance(root, id, { description, category }),
              '已保存描述与分类。'
            )
          }
          variant="outline"
        >
          保存描述与分类
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">打开目录</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries(folders).map(([key, label]) => (
            <Button
              disabled={busy}
              key={key}
              onClick={() =>
                void run(() => window.api.openInstanceFolder(root, id, key as InstanceFolder))
              }
              variant="outline"
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">版本工具</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={busy || Boolean(version.error)}
            onClick={() => void run(() => window.api.exportLaunchScript(root, id))}
            variant="outline"
          >
            导出启动脚本
          </Button>
          <Button
            disabled={busy}
            onClick={() => void run(() => window.api.trashInstance(root, id))}
            variant="outline"
          >
            将实例移入回收站
          </Button>
        </div>
        {!version.error && (
          <>
            <Collapsible open={editingComponents} onOpenChange={setEditingComponents}>
              <CollapsibleTrigger render={<Button variant="outline" />}>
                {editingComponents ? '收起组件配置' : '修改已有实例组件'}
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-4">
                <ModifyComponents id={id} busy={busy} />
              </CollapsibleContent>
            </Collapsible>
            <PackExport versionId={id} />
          </>
        )}
        {message && (
          <Alert role="status">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
