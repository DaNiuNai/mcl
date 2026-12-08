import {
  ItemGroup,
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription
} from '@renderer/components/ui/item'
import { Button } from '@renderer/components/ui/button'
import { FieldLabel } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Switch } from '@renderer/components/ui/switch'
import { Card, CardContent, CardTitle, CardHeader, CardAction } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { EmptyDescription } from '@renderer/components/ui/empty'
import { useEffect, useState } from 'react'
import type { ModLookup } from '@shared/catalog'
export default function ModManager({
  selected,
  isolated,
  switching
}: {
  selected: string
  isolated: boolean
  switching: boolean
}): React.JSX.Element {
  const [files, setFiles] = useState<string[]>([]),
    [picked, setPicked] = useState<string[]>([]),
    [lookup, setLookup] = useState<ModLookup[]>([])
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let alive = true
    window.api.listMods(selected).then(
      (v) => {
        if (alive) {
          setFiles(v)
          setPicked((p) => p.filter((n) => v.includes(n)))
        }
      },
      (e) => {
        if (alive) setMsg(e.message)
      }
    )
    return () => {
      alive = false
    }
  }, [selected, revision])
  const metadata = new Map(lookup.map((v) => [v.file, v]))
  const visible = files.filter(
    (v) =>
      (v + ' ' + (metadata.get(v)?.title ?? '')).toLowerCase().includes(query.toLowerCase()) &&
      (filter === 'all' ||
        (filter === 'updates'
          ? !!metadata.get(v)?.update
          : filter === 'off'
            ? v.endsWith('.disabled')
            : !v.endsWith('.disabled')))
  )
  async function act(
    action: 'import' | 'lookup' | 'enable' | 'disable' | 'delete' | 'update',
    single?: string
  ): Promise<void> {
    const names = single ? [single] : picked.length ? picked : visible
    setBusy(true)
    setMsg('')
    try {
      if (action === 'import') await window.api.addMods(selected)
      else if (action === 'lookup') {
        const result = await window.api.lookupMods(selected, names)
        setLookup((old) => [...old.filter((v) => !names.includes(v.file)), ...result])
        setMsg(
          `已查询 ${result.length} 个模组，${result.filter((v) => v.update).length} 个有更新。`
        )
      } else {
        await window.api.batchMods(selected, names, action)
        setLookup((old) => old.filter((v) => !names.includes(v.file)))
        setPicked([])
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      setRevision((r) => r + 1)
    }
  }
  const blocked = busy || switching
  return (
    <Card aria-label="模组文件">
      <CardHeader>
        <CardTitle>
          <h2>模组文件</h2>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {isolated ? '此实例的独立目录' : '共享游戏目录'} · {files.length} 个模组
        </p>
        <CardAction>
          <Button disabled={blocked} onClick={() => void act('import')} variant="outline">
            导入模组
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            placeholder="搜索文件或项目名"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="搜索文件或项目名"
          />
          <NativeSelect
            aria-label="筛选模组状态"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="max-w-full"
          >
            <NativeSelectOption value="all">全部模组</NativeSelectOption>
            <NativeSelectOption value="on">已启用</NativeSelectOption>
            <NativeSelectOption value="off">已停用</NativeSelectOption>
            <NativeSelectOption value="updates">可更新</NativeSelectOption>
          </NativeSelect>
          <Button disabled={blocked} onClick={() => setRevision((v) => v + 1)} variant="outline">
            刷新
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FieldLabel className="w-fit font-normal">
            <Checkbox
              disabled={blocked || !visible.length}
              checked={visible.length > 0 && visible.every((n) => picked.includes(n))}
              onCheckedChange={(checked) =>
                setPicked(
                  checked
                    ? [...new Set([...picked, ...visible])]
                    : picked.filter((n) => !visible.includes(n))
                )
              }
            />
            全选
          </FieldLabel>
          <Button
            disabled={blocked || !(picked.length || visible.length)}
            onClick={() => void act('lookup')}
            variant="outline"
          >
            查询版本
          </Button>
          {(
            [
              ['enable', '启用'],
              ['disable', '停用'],
              ['update', '更新'],
              ['delete', '移入废纸篓']
            ] as const
          ).map(([action, label]) => (
            <Button
              key={action}
              disabled={blocked || !picked.length}
              onClick={() => void act(action)}
              variant="outline"
            >
              {label}
            </Button>
          ))}
        </div>
        {msg && (
          <Alert role="status">
            <AlertDescription>{msg}</AlertDescription>
          </Alert>
        )}
        {busy && (
          <Alert role="status">
            <AlertDescription>正在处理…</AlertDescription>
          </Alert>
        )}
        <ItemGroup role="list" className="min-w-0 divide-y">
          {visible.map((n) => (
            <Item role="listitem" key={n} className="py-3">
              <Checkbox
                aria-label={'选择 ' + n}
                checked={picked.includes(n)}
                disabled={blocked}
                onCheckedChange={(checked) =>
                  setPicked(checked ? [...picked, n] : picked.filter((x) => x !== n))
                }
              />
              <ItemContent className="min-w-0 break-words">
                <ItemTitle>{n.replace(/\.disabled$/, '')}</ItemTitle>
                <ItemDescription className="break-all">
                  {metadata.get(n)?.error ||
                    [
                      metadata.get(n)?.title,
                      metadata.get(n)?.current,
                      metadata.get(n)?.update?.name
                        ? '可更新至 ' + metadata.get(n)?.update?.name
                        : ''
                    ]
                      .filter(Boolean)
                      .join(' · ') ||
                    (n.endsWith('.disabled') ? '已停用' : '已启用')}
                </ItemDescription>
              </ItemContent>
              <Switch
                checked={!n.endsWith('.disabled')}
                aria-label={n + ' 启用状态'}
                disabled={blocked}
                onCheckedChange={() => void act(n.endsWith('.disabled') ? 'enable' : 'disable', n)}
              />
            </Item>
          ))}
        </ItemGroup>
        {!visible.length && (
          <EmptyDescription className="py-3">没有符合条件的模组。</EmptyDescription>
        )}
      </CardContent>
    </Card>
  )
}
