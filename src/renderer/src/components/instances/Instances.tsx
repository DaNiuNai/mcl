import forestIsland from '@renderer/assets/forest-island.png'
import grassBlock from '@renderer/assets/grass-block.png'
import {
  ItemGroup,
  Item,
  ItemMedia,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemActions
} from '@renderer/components/ui/item'
import { FolderOpen, Check, RefreshCw, Search } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Card, CardContent, CardTitle, CardHeader, CardAction } from '@renderer/components/ui/card'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renderer/components/ui/input-group'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyDescription,
  EmptyTitle,
  EmptyContent
} from '@renderer/components/ui/empty'
import { Badge } from '@renderer/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { useState } from 'react'
import type { GameVersion } from '@shared/launcher'
import type { GamePageProps } from '@renderer/navigation'
import ModManager from './ModManager'
import InstanceManager, { RootManager } from './InstanceManager'
import { categories } from '@shared/instances'
import LaunchPreferences from '@renderer/components/settings/LaunchPreferences'

const versionTypes: Record<string, string> = {
  release: '正式版',
  snapshot: '快照版',
  old_beta: '远古 Beta',
  old_alpha: '远古 Alpha',
  error: '损坏的实例'
}

function versionType(version: GameVersion): string {
  return versionTypes[version.type] || version.type || '自定义'
}

function releaseDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN')
}

export default function Instances({
  state,
  onDownloads,
  onLaunch
}: GamePageProps): React.JSX.Element {
  const [tab, setTab] = useState<'versions' | 'mods' | 'settings' | 'roots'>('versions')
  const [detail, setDetail] = useState('')
  const [group, setGroup] = useState('all')
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const busy = !!pending
  const versions = state.versions.filter(
    (v) =>
      (!type || v.type === type) &&
      (group === 'hidden' ? v.category === 'hidden' : v.category !== 'hidden') &&
      (group === 'favorite'
        ? v.favorite
        : group === 'all' ||
          group === 'hidden' ||
          (v.category && v.category !== 'auto'
            ? v.category
            : v.modded
              ? 'modded'
              : v.type === 'release'
                ? 'normal'
                : 'rare') === group) &&
      (v.id + ' ' + (v.description || '')).toLowerCase().includes(query.trim().toLowerCase())
  )
  const managed = state.versions.find((v) => v.id === detail)
  const selected = state.versions.find((v) => v.id === state.selected)

  async function run(action: string, callback: () => Promise<unknown>): Promise<void> {
    setPending(action)
    setError('')
    try {
      await callback()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setPending('')
    }
  }

  function launch(id: string): void {
    void run('launch', async () => {
      if (id !== state.selected) await window.api.selectVersion(id)
      await onLaunch()
    })
  }

  return (
    <Tabs
      value={tab}
      onValueChange={(next) => {
        setTab(next as typeof tab)
        setError('')
        setDetail('')
      }}
      className="min-w-0 gap-5"
      aria-label="实例管理"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList aria-label="实例管理分类" className="max-w-full">
          {(
            [
              ['versions', '本地实例'],
              ['mods', '模组管理'],
              ['settings', '实例设置'],
              ['roots', '目录列表']
            ] as const
          ).map(([key, label]) => (
            <TabsTrigger key={key} value={key}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <Button
          disabled={busy}
          onClick={() => void run('open', () => window.api.openDirectory())}
          variant="ghost"
        >
          <FolderOpen size={15} aria-hidden="true" />
          打开游戏目录
        </Button>
      </div>
      <TabsContent value={tab} className="flex min-w-0 flex-col gap-4">
        {error && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {tab === 'roots' ? (
          <RootManager current={state.settings.gameDir} />
        ) : tab === 'versions' && managed ? (
          <InstanceManager
            key={managed.id}
            root={state.settings.gameDir}
            version={managed}
            close={() => setDetail('')}
            settings={() =>
              void run('select', async () => {
                await window.api.selectVersion(managed.id)
                setDetail('')
                setTab('settings')
              })
            }
          />
        ) : tab === 'versions' ? (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>
                  已安装的版本 <Badge variant="secondary">{state.versions.length}</Badge>
                </h2>
              </CardTitle>
              <CardAction>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    disabled={busy}
                    onClick={() => void run('refresh', () => window.api.refresh())}
                    variant="outline"
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    {pending === 'refresh' ? '刷新中…' : '刷新'}
                  </Button>
                  {state.versions.length > 0 && <Button onClick={onDownloads}>安装新版本</Button>}
                </div>
              </CardAction>
            </CardHeader>
            <CardContent className="flex min-w-0 flex-col gap-4">
              {state.versions.length > 0 ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <InputGroup className="min-w-40 flex-1">
                      <InputGroupAddon>
                        <Search size={16} aria-hidden="true" />
                      </InputGroupAddon>
                      <InputGroupInput
                        type="search"
                        aria-label="搜索本地实例"
                        placeholder="搜索实例名称"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                      />
                    </InputGroup>
                    <NativeSelect
                      aria-label="实例分类"
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                      className="max-w-full"
                    >
                      <NativeSelectOption value="all">全部分类</NativeSelectOption>
                      <NativeSelectOption value="favorite">收藏夹</NativeSelectOption>
                      {Object.entries(categories)
                        .filter(([key]) => key !== 'auto')
                        .map(([key, label]) => (
                          <NativeSelectOption key={key} value={key}>
                            {label}
                          </NativeSelectOption>
                        ))}
                    </NativeSelect>
                    <NativeSelect
                      aria-label="筛选版本类型"
                      value={type}
                      onChange={(event) => setType(event.target.value)}
                      className="max-w-full"
                    >
                      <NativeSelectOption value="">全部类型</NativeSelectOption>
                      {[...new Set(state.versions.map((v) => v.type))].filter(Boolean).map((t) => (
                        <NativeSelectOption key={t} value={t}>
                          {versionTypes[t] || t}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>

                  <ItemGroup role="list" className="min-w-0 divide-y">
                    {versions.map((v) => (
                      <Item role="listitem" key={v.id} className="py-3">
                        <ItemMedia className="size-10 rounded-md bg-muted">
                          {v.icon ? (
                            <img
                              src={v.icon}
                              alt=""
                              className="size-10 rounded-md object-cover [image-rendering:pixelated]"
                            />
                          ) : (
                            <img className="item-sprite" src={grassBlock} alt="" />
                          )}
                        </ItemMedia>
                        <ItemContent className="min-w-0 break-words">
                          <ItemTitle>
                            {v.favorite ? '★ ' : ''}
                            {v.id}
                          </ItemTitle>
                          {v.description && (
                            <ItemDescription className="break-all">{v.description}</ItemDescription>
                          )}
                          {v.error && (
                            <ItemDescription className="break-all">{v.error}</ItemDescription>
                          )}
                          <ItemDescription className="break-all">
                            {[
                              versionType(v),
                              v.javaMajor ? 'Java ' + v.javaMajor : '',
                              releaseDate(v.releaseTime)
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </ItemDescription>
                        </ItemContent>
                        <ItemActions className="flex-wrap">
                          <Button disabled={busy} onClick={() => setDetail(v.id)} variant="outline">
                            管理
                          </Button>
                          {v.id === state.selected ? (
                            <Badge variant="secondary">
                              <Check size={13} aria-hidden="true" />
                              已选用
                            </Badge>
                          ) : (
                            <Button
                              disabled={busy || Boolean(v.error)}
                              onClick={() =>
                                void run('select', () => window.api.selectVersion(v.id))
                              }
                              variant="outline"
                            >
                              选用
                            </Button>
                          )}
                          <Button
                            disabled={busy || Boolean(v.error)}
                            onClick={() => launch(v.id)}
                            variant="outline"
                          >
                            启动
                          </Button>
                        </ItemActions>
                      </Item>
                    ))}
                  </ItemGroup>

                  {!versions.length && (
                    <EmptyDescription className="py-3">
                      没有匹配的实例。请调整名称或版本类型。
                    </EmptyDescription>
                  )}
                </>
              ) : (
                <Empty className="border border-dashed bg-card">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <img src={forestIsland} className="empty-art" alt="" />
                    </EmptyMedia>
                    <EmptyTitle>还没有本地实例</EmptyTitle>
                    <EmptyDescription>
                      安装 Minecraft 版本，或在设置中选择已有的游戏目录。
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button onClick={onDownloads}>安装游戏版本</Button>
                  </EmptyContent>
                </Empty>
              )}
            </CardContent>
          </Card>
        ) : selected && !selected.error ? (
          <>
            <Field>
              <FieldLabel htmlFor="instances-state-selected">管理实例</FieldLabel>
              <NativeSelect
                aria-label="选择要管理的实例"
                value={state.selected}
                disabled={busy}
                onChange={(event) =>
                  void run('select', () => window.api.selectVersion(event.target.value))
                }
                id="instances-state-selected"
                className="max-w-full"
              >
                {state.versions
                  .filter((v) => !v.error)
                  .map((v) => (
                    <NativeSelectOption key={v.id} value={v.id}>
                      {v.id}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </Field>

            {tab === 'settings' ? (
              <LaunchPreferences
                key={state.settings.gameDir + state.selected}
                root={state.settings.gameDir}
                id={state.selected}
              />
            ) : (
              <ModManager
                key={JSON.stringify([
                  state.settings.gameDir,
                  selected.isolated ?? state.settings.isolated,
                  state.selected
                ])}
                selected={state.selected}
                switching={busy}
                isolated={selected.isolated ?? state.settings.isolated}
              />
            )}
          </>
        ) : (
          <Empty className="border border-dashed bg-card">
            <EmptyHeader>
              <EmptyTitle>先选用一个本地实例</EmptyTitle>
              <EmptyDescription>安装游戏并选用版本后，即可管理对应的模组目录。</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={onDownloads}>前往下载</Button>
            </EmptyContent>
          </Empty>
        )}
      </TabsContent>
    </Tabs>
  )
}
