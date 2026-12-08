import { useEffect, useEffectEvent, useState } from 'react'
import type { ReactNode } from 'react'
import type { CatalogSearch, ResourceKind, ResourceProject, ResourceVersion } from '@shared/catalog'
import ComponentInstaller from './ComponentInstaller'
import '@renderer/assets/styles/downloads.css'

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
const paths = {
  game: 'm12 2 8 4.5v10L12 21l-8-4.5v-10L12 2Zm0 9 8-4.5M12 11 4 6.5M12 11v10',
  mod: 'M8 4h4a2.5 2.5 0 1 1 5 0h3v5a2.5 2.5 0 1 0 0 5v5h-5a2.5 2.5 0 1 0-5 0H5v-6a2.5 2.5 0 1 0 0-5V4h3Z',
  modpack: 'm3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 16l9 5 9-5',
  resourcepack: 'M4 4h16v16H4z M4 16l5-5 4 4 3-3 4 4 M15 8h.01',
  shader:
    'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5 M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z',
  datapack: 'M8 6 3 12l5 6m8-12 5 6-5 6m-3-15-2 18',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 5 6 6',
  refresh: 'M20 5v5h-5M4 19v-5h5M20 10a8 8 0 0 0-14-4m-2 8a8 8 0 0 0 14 4',
  arrow: 'm9 5 7 7-7 7',
  back: 'm14 5-7 7 7 7',
  save: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  check: 'm4 12 5 5L20 6',
  searchEmpty: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 5 6 6M7 10h6'
}
function Glyph({
  name,
  size = 17
}: {
  name: keyof typeof paths
  size?: number
}): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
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
    <div className="dl-notice" role="status">
      {children}
      {retry && (
        <button className="dl-button" onClick={retry}>
          <Glyph name="refresh" size={14} />
          重试
        </button>
      )}
    </div>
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
    <div className="dl-stack">
      <button onClick={back} className="dl-back">
        <Glyph name="back" size={15} />
        版本列表
      </button>
      <div className="dl-panel dl-detail">
        <span className="dl-tile">
          <Glyph name="game" size={28} />
        </span>
        <div>
          <h2>Minecraft {entry.id}</h2>
          <p>
            {types[gameCategory(entry)] ?? entry.type} · {dateLabel(entry.releaseTime)} 发布
          </p>
        </div>
      </div>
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
    <div className="dl-stack">
      <header className="dl-subhead">
        <div>
          <h2>原版游戏</h2>
          <p>Minecraft Java 版</p>
        </div>
        <button className="dl-button" onClick={() => setRefresh(refresh + 1)}>
          <Glyph name="refresh" size={15} />
          刷新清单
        </button>
      </header>
      {!search &&
        pinned
          .filter((v): v is GameEntry => !!v)
          .map((v) => (
            <button key={v.id} className="dl-latest" onClick={() => setSelected(v)}>
              <span className="dl-latest-art" aria-hidden="true">
                <Glyph name="game" size={37} />
              </span>
              <span className="dl-latest-title">
                <small>{gameCategory(v) === 'release' ? '最新正式版' : '最新预览版'}</small>
                <strong>Minecraft {v.id}</strong>
              </span>
              <span className="dl-latest-date">{dateLabel(v.releaseTime)} 发布</span>
              <Glyph name="arrow" />
            </button>
          ))}
      <div className="dl-panel">
        <div className="dl-controls">
          <div className="dl-segments" aria-label="版本类型">
            {[
              ['release', '正式版'],
              ['snapshot', '快照版'],
              ['old', '远古版'],
              ['special', '愚人节版'],
              ['all', '全部']
            ].map(([key, label]) => (
              <button
                key={key}
                aria-pressed={active === key}
                onClick={() => {
                  setActive(key)
                  setLimit(30)
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="dl-search">
            <Glyph name="search" />
            <input
              aria-label="搜索游戏版本"
              placeholder="搜索版本号"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setLimit(30)
              }}
            />
          </label>
        </div>
        {error ? (
          <Notice retry={() => setRefresh(refresh + 1)}>{error}</Notice>
        ) : !versions ? (
          <Notice>正在获取 Mojang 版本清单…</Notice>
        ) : filtered.length === 0 ? (
          <Notice>
            <Glyph name="searchEmpty" />
            没有符合条件的游戏版本
          </Notice>
        ) : (
          <>
            <div className="dl-rows">
              {filtered.slice(0, limit).map((v) => (
                <button className="dl-game-row" onClick={() => setSelected(v)} key={v.id}>
                  <span className={`dl-mini-tile dl-${v.type}`}>
                    <Glyph name="game" size={20} />
                  </span>
                  <span className="dl-game-id">
                    <strong>{v.id}</strong>
                    <small>{types[gameCategory(v)] ?? v.type}</small>
                  </span>
                  {installedIds.includes(v.id) && (
                    <span className="dl-installed">
                      <Glyph name="check" size={13} />
                      已安装
                    </span>
                  )}
                  <span className="dl-row-date">{dateLabel(v.releaseTime)}</span>
                  <Glyph name="arrow" size={15} />
                </button>
              ))}
            </div>
            {filtered.length > limit && (
              <button className="dl-more" onClick={() => setLimit(limit + 30)}>
                显示更多版本（{filtered.length - limit}）
              </button>
            )}
          </>
        )}
      </div>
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
    <span className="dl-project-icon">
      {project.icon && !failed ? (
        <img src={project.icon} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <Glyph name={kind} size={25} />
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
      <button
        className="dl-back"
        disabled={!info.data}
        onClick={() => {
          if (info.data) open(info.data)
        }}
      >
        {dep.required ? '必需前置' : '可选前置'} · {info.data?.title ?? dep.title}
      </button>
      {info.error && <small>{info.error}</small>}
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
    <div className="dl-files">
      {version.files.map((file) => (
        <div key={file.name}>
          <span>
            {file.name}
            <small>{fileSize(file.size)}</small>
          </span>
          {kind === 'modpack' && (
            <button
              className="dl-primary"
              disabled={!!saving}
              onClick={() => void save(file.name, true)}
            >
              安装整合包
            </button>
          )}
          <button className="dl-button" disabled={!!saving} onClick={() => void save(file.name)}>
            <Glyph name="save" size={14} />
            {saving === file.name ? '保存中…' : '另存为'}
          </button>
        </div>
      ))}
      {kind !== 'modpack' &&
        version.dependencies?.map((dep) => (
          <Dependency key={dep.id} dep={dep} open={openProject} />
        ))}
      {saved && <p role="status">{saved}</p>}
      {error && (
        <p className="dl-error" role="alert">
          {error}
        </p>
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
  const [open, setOpen] = useState('')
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
    <div className="dl-stack">
      <button className="dl-back" onClick={back}>
        <Glyph name="back" size={15} />
        返回搜索结果
      </button>
      <div className="dl-panel dl-detail">
        <ResourceIcon project={project} kind={filters.kind} />
        <div>
          <h2>{project.title}</h2>
          <p>
            {project.author} · {countFormat.format(project.downloads)} 次下载
          </p>
        </div>
      </div>
      <button
        className="dl-back"
        onClick={() =>
          void window.api.resourceWebsite(project.id).catch((e) => setWebError(message(e)))
        }
      >
        在 {project.source === 'curseforge' ? 'CurseForge' : 'Modrinth'} 查看项目 ↗
      </button>
      {webError && <p className="dl-error">{webError}</p>}
      <p className="dl-description">{project.description}</p>
      <div className="dl-panel">
        <h3 className="dl-list-heading">可下载版本{data && <small>{data.length}</small>}</h3>
        {error ? (
          <Notice retry={() => setRefresh(refresh + 1)}>{error}</Notice>
        ) : !data ? (
          <Notice>正在获取版本文件…</Notice>
        ) : !data.length ? (
          <Notice>所选条件下没有可下载版本</Notice>
        ) : (
          <>
            {data.slice(0, limit).map((v) => (
              <div className="dl-version" key={v.id}>
                <button
                  aria-expanded={open === v.id}
                  className="dl-version-row"
                  onClick={() => setOpen(open === v.id ? '' : v.id)}
                >
                  <span>
                    <strong>{v.name || v.number}</strong>
                    <small>
                      {v.loaders.join(' / ')} ·{' '}
                      {v.gameVersions.length > 3
                        ? `${v.gameVersions.slice(0, 3).join('、')} 等 ${v.gameVersions.length} 个游戏版本`
                        : v.gameVersions.join('、')}
                    </small>
                  </span>
                  <small>{dateLabel(v.published)}</small>
                  <Glyph name="arrow" size={15} />
                </button>
                {open === v.id && (
                  <ResourceFiles version={v} kind={filters.kind} openProject={setChild} />
                )}
              </div>
            ))}
            {data.length > limit && (
              <button className="dl-more" onClick={() => setLimit(limit + 20)}>
                显示更多版本
              </button>
            )}
          </>
        )}
      </div>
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
    <div className="dl-stack">
      <header className="dl-subhead">
        <div>
          <h2>{sections[kind]}</h2>
          <p>Modrinth · CurseForge</p>
        </div>
        {kind === 'modpack' && (
          <button
            className="dl-button"
            onClick={() => void importPack()}
            disabled={busy || importing}
          >
            <Glyph name="modpack" size={16} />
            {importing ? '正在导入…' : '导入本地整合包'}
          </button>
        )}
      </header>
      {importError && (
        <p className="dl-error" role="alert">
          {importError}
        </p>
      )}
      <form
        className="dl-panel dl-filter-form"
        onSubmit={(e) => {
          e.preventDefault()
          setFilters({ ...fields, page: 1 })
          setRefresh(refresh + 1)
        }}
      >
        <label className="dl-search">
          <Glyph name="search" />
          <input
            aria-label="资源名称"
            placeholder={`搜索${sections[kind]}名称`}
            maxLength={200}
            value={fields.query}
            onChange={(e) => setFields({ ...fields, query: e.target.value })}
          />
        </label>
        <input
          className="dl-input"
          aria-label="适用游戏版本"
          placeholder="游戏版本"
          maxLength={64}
          value={fields.gameVersion}
          onChange={(e) => setFields({ ...fields, gameVersion: e.target.value })}
        />
        {(kind === 'mod' || kind === 'modpack') && (
          <select
            aria-label="模组加载器"
            value={fields.loader}
            onChange={(e) => setFields({ ...fields, loader: e.target.value })}
          >
            <option value="">全部加载器</option>
            {['Fabric', 'Forge', 'NeoForge', 'Quilt'].map((l) => (
              <option key={l} value={l.toLowerCase()}>
                {l}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="资源来源"
          value={fields.source}
          onChange={(e) =>
            setFields({ ...fields, source: e.target.value as CatalogSearch['source'], tag: '' })
          }
        >
          <option value="all">全部来源</option>
          <option value="modrinth">Modrinth</option>
          <option value="curseforge">CurseForge</option>
        </select>
        <select
          aria-label="资源标签"
          value={fields.tag ?? ''}
          onChange={(e) => setFields({ ...fields, tag: e.target.value })}
        >
          <option value="">全部标签</option>
          {tags.data?.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select
          aria-label="资源排序"
          value={fields.sort}
          onChange={(e) => setFields({ ...fields, sort: e.target.value as CatalogSearch['sort'] })}
        >
          <option value="downloads">下载量优先</option>
          <option value="relevance">相关度优先</option>
          <option value="updated">最近更新</option>
        </select>
        <button className="dl-primary" type="submit">
          搜索
        </button>
        <button
          className="dl-button"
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
        >
          按当前实例筛选
        </button>
      </form>
      <details className="dl-panel dl-key">
        <summary>资源来源与中文名称</summary>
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
          <label>
            CurseForge Core API Key
            <input
              type="password"
              value={key}
              autoComplete="off"
              placeholder="或设置 MCL_CURSEFORGE_API_KEY"
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          <button className="dl-button">应用到本次会话</button>
        </form>
        <div className="dl-custom-names">
          <button
            className="dl-button"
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
          >
            导入中文映射
          </button>
          <small>JSON 格式，例如 {'{"钠": "Sodium"}'}。自定义映射优先于内置别名。</small>
        </div>
        {keyMessage && <p>{keyMessage}</p>}
      </details>
      {data?.warning && (
        <p className="dl-description" role="status">
          {data.warning}
        </p>
      )}
      <div className="dl-panel">
        <h3 className="dl-list-heading">
          {filters.query ? '搜索结果' : filters.sort === 'downloads' ? '热门资源' : '资源列表'}
          {data && <small>{data.total.toLocaleString()}</small>}
        </h3>
        {error ? (
          <Notice retry={() => setRefresh(refresh + 1)}>{error}</Notice>
        ) : !data ? (
          <Notice>正在获取社区资源…</Notice>
        ) : !data.projects.length ? (
          <Notice>
            <Glyph name="searchEmpty" />
            没有符合条件的资源
          </Notice>
        ) : (
          <>
            {data.projects.map((p) => (
              <button className="dl-project-row" key={p.id} onClick={() => setProject(p)}>
                <ResourceIcon project={p} kind={kind} />
                <span className="dl-project">
                  <strong>{p.title}</strong>
                  <span>{p.description}</span>
                  <small>
                    {p.source === 'curseforge' ? 'CurseForge' : 'Modrinth'} · {p.author} ·{' '}
                    {countFormat.format(p.downloads)} 次下载
                  </small>
                </span>
                <Glyph name="arrow" size={15} />
              </button>
            ))}
            {pages > 1 && (
              <div className="dl-pager">
                <button
                  className="dl-button"
                  disabled={filters.page === 1}
                  onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                >
                  上一页
                </button>
                <span>
                  第 {filters.page} / {pages} 页
                </span>
                <button
                  className="dl-button"
                  disabled={filters.page >= pages}
                  onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                >
                  下一页
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default function Downloads(props: DownloadsProps): React.JSX.Element {
  const [local, setLocal] = useState<DownloadSection>('game')
  const section = props.section ?? local
  return (
    <section className="dl-page" aria-label="下载">
      <nav className="dl-nav" aria-label="下载分类">
        {(Object.keys(sections) as DownloadSection[]).map((key) => (
          <button
            aria-current={section === key ? 'page' : undefined}
            key={key}
            onClick={() => {
              setLocal(key)
              props.onSectionChange?.(key)
            }}
          >
            <Glyph name={key} />
            {sections[key]}
          </button>
        ))}
      </nav>
      {section === 'game' ? (
        <Games {...props} />
      ) : (
        <Catalog key={section} kind={section} busy={props.busy} onImportPack={props.onImportPack} />
      )}
    </section>
  )
}
