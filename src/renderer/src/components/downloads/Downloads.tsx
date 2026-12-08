import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent
} from '@renderer/components/ui/accordion'
import {
  Layers,
  ChevronDown,
  Download,
  ChevronRight,
  Check,
  RefreshCw,
  Search,
  SearchX,
  ChevronLeft
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel, FieldGroup } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Card, CardHeader, CardTitle, CardContent } from '@renderer/components/ui/card'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renderer/components/ui/input-group'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { Badge } from '@renderer/components/ui/badge'
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent
} from '@renderer/components/ui/collapsible'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { useEffect, useEffectEvent, useState } from 'react'
import type { ReactNode } from 'react'
import grassBlock from '@renderer/assets/grass-block.png'
import pickaxe from '@renderer/assets/minecraft/textures/item/diamond_pickaxe.png'
import bundle from '@renderer/assets/minecraft/textures/item/bundle.png'
import painting from '@renderer/assets/minecraft/textures/item/painting.png'
import shard from '@renderer/assets/minecraft/textures/item/amethyst_shard.png'
import book from '@renderer/assets/minecraft/textures/item/knowledge_book.png'
import type { CatalogSearch, ResourceKind, ResourceProject, ResourceVersion } from '@shared/catalog'
import ComponentInstaller from './ComponentInstaller'

export type DownloadSection = 'game' | ResourceKind
interface GameEntry {
  id: string
  type: string
  releaseTime: string
}
interface DownloadsProps {
  installedIds: string[]
  loadVersions: () => Promise<GameEntry[]>
  onImportPack: () => Promise<void>
  onInstall: (id: string, loader?: 'fabric' | 'quilt') => Promise<void>
  busy?: boolean
  section?: DownloadSection
  onSectionChange?: (section: DownloadSection) => void
}
const sections: Record<DownloadSection, string> = {
  game: '原版游戏',
  mod: '模组',
  modpack: '整合包',
  resourcepack: '资源包',
  shader: '光影包',
  datapack: '数据包'
}
const types: Record<string, string> = {
  release: '正式版',
  snapshot: '快照版',
  special: '愚人节版',
  old_alpha: '远古 Alpha',
  old_beta: '远古 Beta'
}
const resourceIcons = {
  game: grassBlock,
  mod: pickaxe,
  modpack: bundle,
  resourcepack: painting,
  shader: shard,
  datapack: book
}
function ResourceTypeIcon({ kind }: { kind: DownloadSection }): React.JSX.Element {
  return <img className="item-sprite" src={resourceIcons[kind]} alt="" />
}
function message(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const clean = raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
  return /fetch failed|net::ERR_|aborted|timed out|network error/i.test(clean)
    ? '无法连接到下载服务，请检查网络后重试。'
    : clean
}

function useRequest<T>(key: string, fetchData: () => Promise<T>): { data?: T; error?: string } {
  const [state, setState] = useState<{ key: string; data?: T; error?: string } | undefined>()
  const run = useEffectEvent(fetchData)
  useEffect(() => {
    let current = true
    Promise.resolve()
      .then(() => (current ? run() : undefined))
      .then(
        (data) => {
          if (current) setState({ key, data })
        },
        (error) => {
          if (current) setState({ key, error: message(error) })
        }
      )
    return () => {
      current = false
    }
  }, [key])
  return state?.key === key ? state : {}
}

function Notice({
  children,
  retry
}: {
  children: ReactNode
  retry?: () => void
}): React.JSX.Element {
  return (
    <Alert role="status">
      <AlertDescription>
        {children}
        {retry && (
          <Button onClick={retry} variant="outline">
            <RefreshCw size={14} aria-hidden="true" />
            重试
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

function dateLabel(date: string): string {
  const parsed = new Date(date)
  return Number.isNaN(parsed.getTime())
    ? '日期未知'
    : parsed.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}
const countFormat = new Intl.NumberFormat('zh-CN', {
  notation: 'compact',
  maximumFractionDigits: 1
})
function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function InstallPanel({
  entry,
  installedIds,
  busy,
  back
}: Pick<DownloadsProps, 'installedIds' | 'onInstall' | 'busy'> & {
  entry: GameEntry
  back: () => void
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Button onClick={back} variant="ghost" className="w-fit self-start">
        <ChevronLeft size={15} aria-hidden="true" />
        版本列表
      </Button>
      <Card>
        <CardContent className="flex items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-muted">
            <ResourceTypeIcon kind="game" />
          </span>
          <div>
            <h2 className="text-base font-semibold">Minecraft {entry.id}</h2>
            <p className="text-sm leading-relaxed">
              {types[gameCategory(entry)] ?? entry.type} · {dateLabel(entry.releaseTime)} 发布
            </p>
          </div>
        </CardContent>
      </Card>
      <ComponentInstaller game={entry.id} busy={busy} installed={installedIds.includes(entry.id)} />
    </div>
  )
}

const aprilVersions = new Set([
  '20w14infinite',
  '20w14∞',
  '3d shareware v1.34',
  '1.rv-pre1',
  '15w14a',
  '2.0',
  '22w13oneblockatatime',
  '23w13a_or_b',
  '24w14potato',
  '25w14craftmine',
  '26w14a'
])
function gameCategory(v: GameEntry): string {
  if (v.type === 'special' || aprilVersions.has(v.id.toLowerCase())) return 'special'
  if (v.type === 'snapshot') {
    const date = new Date(Date.parse(v.releaseTime) + 2 * 3600 * 1000)
    if (date.getUTCMonth() === 3 && date.getUTCDate() === 1) return 'special'
  }
  return v.type
}
function Games({ installedIds, onInstall, busy, loadVersions }: DownloadsProps): React.JSX.Element {
  const [refresh, setRefresh] = useState(0)
  const [active, setActive] = useState('release')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(30)
  const [selected, setSelected] = useState<GameEntry>()
  const { data: versions, error } = useRequest(String(refresh), loadVersions)
  if (selected)
    return (
      <InstallPanel
        entry={selected}
        installedIds={installedIds}
        busy={busy}
        onInstall={onInstall}
        back={() => setSelected(undefined)}
      />
    )
  const needle = search.trim().toLowerCase()
  const ordered = [...(versions ?? [])].sort(
    (a, b) => Date.parse(b.releaseTime) - Date.parse(a.releaseTime)
  )
  const filtered = ordered.filter(
    (v) =>
      (active === 'all' ||
        active === gameCategory(v) ||
        (active === 'old' && v.type.startsWith('old_'))) &&
      v.id.toLowerCase().includes(needle)
  )
  if (needle)
    filtered.sort(
      (a, b) => Number(b.id.toLowerCase() === needle) - Number(a.id.toLowerCase() === needle)
    )
  const latest = ordered.find((v) => gameCategory(v) === 'release')
  const preview = ordered.find((v) => gameCategory(v) === 'snapshot')
  const pinned =
    active === 'snapshot'
      ? [preview]
      : active === 'release'
        ? [
            latest,
            preview && latest && Date.parse(preview.releaseTime) > Date.parse(latest.releaseTime)
              ? preview
              : undefined
          ]
        : []
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">原版游戏</h2>
          <p className="text-sm leading-relaxed">Minecraft Java 版</p>
        </div>
        <Button onClick={() => setRefresh(refresh + 1)} variant="outline">
          <RefreshCw size={15} aria-hidden="true" />
          刷新清单
        </Button>
      </header>
      {!search &&
        pinned
          .filter((v): v is GameEntry => !!v)
          .map((v) => (
            <Button
              key={v.id}
              onClick={() => setSelected(v)}
              variant="ghost"
              className="h-auto w-full min-w-0 justify-start gap-3 whitespace-normal py-3 text-left"
            >
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted"
              >
                <ResourceTypeIcon kind="game" />
              </span>
              <span className="grid min-w-0 flex-1 gap-1 break-words">
                <small className="text-xs text-muted-foreground">
                  {gameCategory(v) === 'release' ? '最新正式版' : '最新预览版'}
                </small>
                <strong>Minecraft {v.id}</strong>
              </span>
              <span className="ml-auto text-xs text-muted-foreground">
                {dateLabel(v.releaseTime)} 发布
              </span>
              <ChevronRight aria-hidden="true" />
            </Button>
          ))}
      <Card>
        <CardContent className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <ToggleGroup
              variant="outline"
              aria-label="版本类型"
              value={[active]}
              onValueChange={(values) => {
                if (values[0]) {
                  setActive(values[0])
                  setLimit(30)
                }
              }}
              className="flex-wrap"
            >
              {[
                ['release', '正式版'],
                ['snapshot', '快照版'],
                ['old', '远古版'],
                ['special', '愚人节版'],
                ['all', '全部']
              ].map(([key, label]) => (
                <ToggleGroupItem key={key} value={key}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <InputGroup className="min-w-40 flex-1">
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                aria-label="搜索游戏版本"
                placeholder="搜索版本号"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setLimit(30)
                }}
              />
            </InputGroup>
          </div>
          {error ? (
            <Notice retry={() => setRefresh(refresh + 1)}>{error}</Notice>
          ) : !versions ? (
            <Notice>正在获取 Mojang 版本清单…</Notice>
          ) : filtered.length === 0 ? (
            <Notice>
              <SearchX aria-hidden="true" />
              没有符合条件的游戏版本
            </Notice>
          ) : (
            <>
              <div className="grid divide-y">
                {filtered.slice(0, limit).map((v) => (
                  <Button
                    onClick={() => setSelected(v)}
                    key={v.id}
                    variant="ghost"
                    className="h-auto w-full min-w-0 justify-start gap-3 whitespace-normal py-3 text-left"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-md bg-muted">
                      <ResourceTypeIcon kind="game" />
                    </span>
                    <span className="grid min-w-0 flex-1 gap-1 break-words">
                      <strong>{v.id}</strong>
                      <small className="text-xs text-muted-foreground">
                        {types[gameCategory(v)] ?? v.type}
                      </small>
                    </span>
                    {installedIds.includes(v.id) && (
                      <Badge variant="secondary">
                        <Check size={13} aria-hidden="true" />
                        已安装
                      </Badge>
                    )}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {dateLabel(v.releaseTime)}
                    </span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </Button>
                ))}
              </div>

              {filtered.length > limit && (
                <Button onClick={() => setLimit(limit + 30)} variant="outline" className="w-full">
                  显示更多版本（{filtered.length - limit}）
                </Button>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function ResourceIcon({
  project,
  kind
}: {
  project: ResourceProject
  kind: ResourceKind
}): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-muted [&>img]:size-full [&>img]:object-cover">
      {project.icon && !failed ? (
        <img src={project.icon} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <ResourceTypeIcon kind={kind} />
      )}
    </span>
  )
}

function Dependency({
  dep,
  open
}: {
  dep: { id: string; title: string; required: boolean }
  open: (p: ResourceProject) => void
}): React.JSX.Element {
  const info = useRequest(dep.id, () => window.api.resourceProject(dep.id))
  return (
    <span>
      <Button
        disabled={!info.data}
        onClick={() => {
          if (info.data) open(info.data)
        }}
        variant="ghost"
        className="w-fit self-start"
      >
        {dep.required ? '必需前置' : '可选前置'} · {info.data?.title ?? dep.title}
      </Button>
      {info.error && <small className="text-xs text-muted-foreground">{info.error}</small>}
    </span>
  )
}
function ResourceFiles({
  version,
  kind,
  openProject
}: {
  version: ResourceVersion
  kind: ResourceKind
  openProject: (p: ResourceProject) => void
}): React.JSX.Element {
  const [saving, setSaving] = useState('')
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  async function save(name: string, install = false): Promise<void> {
    setSaving(name)
    setError('')
    try {
      if (install) {
        await window.api.installOnlinePack(version.id, name)
        setSaved('整合包安装完成')
      } else {
        const path = await window.api.resourceSave(kind, version.id, name)
        if (path) setSaved('已保存到 ' + path)
      }
    } catch (failure) {
      setError(message(failure))
    } finally {
      setSaving('')
    }
  }
  return (
    <div className="grid gap-3 rounded-md bg-muted/50 p-3 [&>div]:flex [&>div]:flex-wrap [&>div]:items-center [&>div]:gap-2 [&>div>span]:min-w-0 [&>div>span]:flex-1 [&>div>span]:break-all [&_small]:block">
      {version.files.map((file) => (
        <div key={file.name}>
          <span>
            {file.name}
            <small className="text-xs text-muted-foreground">{fileSize(file.size)}</small>
          </span>
          {kind === 'modpack' && (
            <Button disabled={!!saving} onClick={() => void save(file.name, true)}>
              安装整合包
            </Button>
          )}
          <Button disabled={!!saving} onClick={() => void save(file.name)} variant="outline">
            <Download size={14} aria-hidden="true" />
            {saving === file.name ? '保存中…' : '另存为'}
          </Button>
        </div>
      ))}
      {kind !== 'modpack' &&
        version.dependencies?.map((dep) => (
          <Dependency key={dep.id} dep={dep} open={openProject} />
        ))}
      {saved && (
        <Alert role="status">
          <AlertDescription>{saved}</AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

function ProjectDetail({
  project,
  filters,
  back
}: {
  project: ResourceProject
  filters: CatalogSearch
  back: () => void
}): React.JSX.Element {
  const [refresh, setRefresh] = useState(0)
  const [child, setChild] = useState<ResourceProject>()
  const [webError, setWebError] = useState('')
  const [limit, setLimit] = useState(20)
  const { data, error } = useRequest(String(refresh), () =>
    window.api.getResourceVersions(
      project.id,
      filters.gameVersion,
      filters.kind === 'datapack' ? 'datapack' : filters.loader
    )
  )
  if (child)
    return (
      <ProjectDetail
        key={child.id}
        project={child}
        filters={{ ...filters, kind: 'mod' }}
        back={() => setChild(undefined)}
      />
    )
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Button onClick={back} variant="ghost" className="w-fit self-start">
        <ChevronLeft size={15} aria-hidden="true" />
        返回搜索结果
      </Button>
      <Card>
        <CardContent className="flex items-center gap-4">
          <ResourceIcon project={project} kind={filters.kind} />
          <div>
            <h2 className="text-base font-semibold">{project.title}</h2>
            <p className="text-sm leading-relaxed">
              {project.author} · {countFormat.format(project.downloads)} 次下载
            </p>
          </div>
        </CardContent>
      </Card>
      <Button
        onClick={() =>
          void window.api.resourceWebsite(project.id).catch((e) => setWebError(message(e)))
        }
        variant="ghost"
        className="w-fit self-start"
      >
        在 {project.source === 'curseforge' ? 'CurseForge' : 'Modrinth'} 查看项目 ↗
      </Button>
      {webError && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>{webError}</AlertDescription>
        </Alert>
      )}
      <p className="text-sm text-muted-foreground">{project.description}</p>
      <Card>
        <CardHeader>
          <CardTitle>
            <h3 className="flex items-center gap-2">
              可下载版本
              {data && <small className="text-xs text-muted-foreground">{data.length}</small>}
            </h3>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          {error ? (
            <Notice retry={() => setRefresh(refresh + 1)}>{error}</Notice>
          ) : !data ? (
            <Notice>正在获取版本文件…</Notice>
          ) : !data.length ? (
            <Notice>所选条件下没有可下载版本</Notice>
          ) : (
            <>
              <Accordion>
                {data.slice(0, limit).map((v) => (
                  <AccordionItem key={v.id} value={v.id}>
                    <AccordionTrigger>
                      <span className="grid min-w-0 flex-1 gap-1 text-left">
                        <strong>{v.name || v.number}</strong>
                        <small className="text-xs text-muted-foreground">
                          {v.loaders.join(' / ')} ·{' '}
                          {v.gameVersions.length > 3
                            ? `${v.gameVersions.slice(0, 3).join('、')} 等 ${v.gameVersions.length} 个游戏版本`
                            : v.gameVersions.join('、')}
                        </small>
                      </span>
                      <small className="text-xs text-muted-foreground">
                        {dateLabel(v.published)}
                      </small>
                    </AccordionTrigger>
                    <AccordionContent>
                      <ResourceFiles version={v} kind={filters.kind} openProject={setChild} />
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
              {data.length > limit && (
                <Button onClick={() => setLimit(limit + 20)} variant="outline" className="w-full">
                  显示更多版本
                </Button>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function Catalog({
  kind,
  busy,
  onImportPack
}: Pick<DownloadsProps, 'busy' | 'onImportPack'> & { kind: ResourceKind }): React.JSX.Element {
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState('')
  async function importPack(): Promise<void> {
    setImporting(true)
    setImportError('')
    try {
      await onImportPack()
    } catch (error) {
      setImportError(message(error))
    } finally {
      setImporting(false)
    }
  }
  const [filters, setFilters] = useState<CatalogSearch>({
    kind,
    query: '',
    gameVersion: '',
    loader: '',
    sort: 'downloads',
    source: 'all',
    page: 1
  })
  const [fields, setFields] = useState(filters)
  const [key, setKey] = useState('')
  const [keyMessage, setKeyMessage] = useState('')

  const [refresh, setRefresh] = useState(0)
  const [project, setProject] = useState<ResourceProject>()
  const tags = useRequest(JSON.stringify([kind, fields.source, refresh]), () =>
    window.api.resourceTags(kind, fields.source ?? 'all')
  )
  const { data, error } = useRequest(JSON.stringify([filters, refresh]), () =>
    window.api.searchResources(filters)
  )
  if (project)
    return <ProjectDetail project={project} filters={filters} back={() => setProject(undefined)} />
  const pages = data?.pages ?? Math.ceil((data?.total ?? 0) / 12)
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{sections[kind]}</h2>
          <p className="text-sm leading-relaxed">Modrinth · CurseForge</p>
        </div>
        {kind === 'modpack' && (
          <Button onClick={() => void importPack()} disabled={busy || importing} variant="outline">
            <Layers size={16} aria-hidden="true" />
            {importing ? '正在导入…' : '导入本地整合包'}
          </Button>
        )}
      </header>
      {importError && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>{importError}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setFilters({ ...fields, page: 1 })
              setRefresh(refresh + 1)
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <InputGroup className="min-w-40 flex-1">
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                aria-label="资源名称"
                placeholder={`搜索${sections[kind]}名称`}
                maxLength={200}
                value={fields.query}
                onChange={(e) => setFields({ ...fields, query: e.target.value })}
              />
            </InputGroup>
            <Input
              aria-label="适用游戏版本"
              placeholder="游戏版本"
              maxLength={64}
              value={fields.gameVersion}
              onChange={(e) => setFields({ ...fields, gameVersion: e.target.value })}
              className="min-w-32 flex-1"
            />
            {(kind === 'mod' || kind === 'modpack') && (
              <NativeSelect
                aria-label="模组加载器"
                value={fields.loader}
                onChange={(e) => setFields({ ...fields, loader: e.target.value })}
                className="max-w-full"
              >
                <NativeSelectOption value="">全部加载器</NativeSelectOption>
                {['Fabric', 'Forge', 'NeoForge', 'Quilt'].map((l) => (
                  <NativeSelectOption key={l} value={l.toLowerCase()}>
                    {l}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
            <NativeSelect
              aria-label="资源来源"
              value={fields.source}
              onChange={(e) =>
                setFields({ ...fields, source: e.target.value as CatalogSearch['source'], tag: '' })
              }
              className="max-w-full"
            >
              <NativeSelectOption value="all">全部来源</NativeSelectOption>
              <NativeSelectOption value="modrinth">Modrinth</NativeSelectOption>
              <NativeSelectOption value="curseforge">CurseForge</NativeSelectOption>
            </NativeSelect>
            <NativeSelect
              aria-label="资源标签"
              value={fields.tag ?? ''}
              onChange={(e) => setFields({ ...fields, tag: e.target.value })}
              className="max-w-full"
            >
              <NativeSelectOption value="">全部标签</NativeSelectOption>
              {tags.data?.map((t) => (
                <NativeSelectOption key={t.value} value={t.value}>
                  {t.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label="资源排序"
              value={fields.sort}
              onChange={(e) =>
                setFields({ ...fields, sort: e.target.value as CatalogSearch['sort'] })
              }
              className="max-w-full"
            >
              <NativeSelectOption value="downloads">下载量优先</NativeSelectOption>
              <NativeSelectOption value="relevance">相关度优先</NativeSelectOption>
              <NativeSelectOption value="updated">最近更新</NativeSelectOption>
            </NativeSelect>
            <Button type="submit">搜索</Button>
            <Button
              type="button"
              onClick={() =>
                void window.api.currentResourceFilter().then(
                  (v) => {
                    const next = {
                      ...fields,
                      gameVersion: v.gameVersion,
                      loader: kind === 'mod' || kind === 'modpack' ? v.loader : '',
                      page: 1
                    }
                    setFields(next)
                    setFilters(next)
                    setImportError('')
                  },
                  (e) => setImportError(message(e))
                )
              }
              variant="outline"
            >
              按当前实例筛选
            </Button>
          </form>
        </CardContent>
      </Card>
      <Collapsible className="min-w-0 rounded-lg border bg-card p-3">
        <CollapsibleTrigger render={<Button variant="ghost" className="w-full justify-between" />}>
          资源来源与中文名称
          <ChevronDown data-icon="inline-end" />
        </CollapsibleTrigger>
        <CollapsibleContent className="grid gap-3 pt-3" keepMounted>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void window.api.setCurseKey(key.trim()).then(
                () => {
                  setKey('')
                  setKeyMessage('已更新当前会话凭证')
                  setRefresh((n) => n + 1)
                },
                (e) => setKeyMessage(message(e))
              )
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="downloads-key">CurseForge Core API Key</FieldLabel>
                <Input
                  type="password"
                  value={key}
                  autoComplete="off"
                  placeholder="或设置 MCL_CURSEFORGE_API_KEY"
                  onChange={(e) => setKey(e.target.value)}
                  id="downloads-key"
                />
              </Field>
              <Button type="submit">应用到本次会话</Button>
            </FieldGroup>
          </form>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() =>
                void window.api.importResourceNames().then(
                  (count) => {
                    if (count !== null) {
                      setKeyMessage('已导入 ' + count + ' 个名称')
                      setRefresh((v) => v + 1)
                    }
                  },
                  (e) => setKeyMessage(message(e))
                )
              }
              variant="outline"
            >
              导入中文映射
            </Button>
            <small className="text-xs text-muted-foreground">
              JSON 格式，例如 {'{"钠": "Sodium"}'}。自定义映射优先于内置别名。
            </small>
          </div>
          {keyMessage && <p className="text-sm leading-relaxed">{keyMessage}</p>}
        </CollapsibleContent>
      </Collapsible>
      {data?.warning && (
        <Alert role="status">
          <AlertDescription>{data.warning}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h3 className="flex items-center gap-2">
              {filters.query ? '搜索结果' : filters.sort === 'downloads' ? '热门资源' : '资源列表'}
              {data && (
                <small className="text-xs text-muted-foreground">
                  {data.total.toLocaleString()}
                </small>
              )}
            </h3>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          {error ? (
            <Notice retry={() => setRefresh(refresh + 1)}>{error}</Notice>
          ) : !data ? (
            <Notice>正在获取社区资源…</Notice>
          ) : !data.projects.length ? (
            <Notice>
              <SearchX aria-hidden="true" />
              没有符合条件的资源
            </Notice>
          ) : (
            <>
              {data.projects.map((p) => (
                <Button
                  key={p.id}
                  onClick={() => setProject(p)}
                  variant="ghost"
                  className="h-auto w-full min-w-0 justify-start gap-3 whitespace-normal py-3 text-left"
                >
                  <ResourceIcon project={p} kind={kind} />
                  <span className="grid min-w-0 flex-1 gap-1 break-words">
                    <strong>{p.title}</strong>
                    <span>{p.description}</span>
                    <small className="text-xs text-muted-foreground">
                      {p.source === 'curseforge' ? 'CurseForge' : 'Modrinth'} · {p.author} ·{' '}
                      {countFormat.format(p.downloads)} 次下载
                    </small>
                  </span>
                  <ChevronRight size={15} aria-hidden="true" />
                </Button>
              ))}

              {pages > 1 && (
                <div className="flex items-center justify-end gap-2">
                  <Button
                    disabled={filters.page === 1}
                    onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                    variant="outline"
                  >
                    上一页
                  </Button>
                  <span>
                    第 {filters.page} / {pages} 页
                  </span>
                  <Button
                    disabled={filters.page >= pages}
                    onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                    variant="outline"
                  >
                    下一页
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default function Downloads(props: DownloadsProps): React.JSX.Element {
  const [local, setLocal] = useState<DownloadSection>('game')
  const section = props.section ?? local
  return (
    <Tabs
      value={section}
      onValueChange={(next) => {
        const key = next as DownloadSection
        setLocal(key)
        props.onSectionChange?.(key)
      }}
      className="min-w-0 gap-5"
      aria-label="下载"
    >
      <TabsList aria-label="下载分类" className="max-w-full">
        {(Object.keys(sections) as DownloadSection[]).map((key) => (
          <TabsTrigger key={key} value={key}>
            <ResourceTypeIcon kind={key} />
            {sections[key]}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={section} className="flex min-w-0 flex-col gap-4">
        {section === 'game' ? (
          <Games {...props} />
        ) : (
          <Catalog
            key={section}
            kind={section}
            busy={props.busy}
            onImportPack={props.onImportPack}
          />
        )}
      </TabsContent>
    </Tabs>
  )
}
