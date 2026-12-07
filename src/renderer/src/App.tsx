import { useCallback, useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import type { LauncherState } from '../../shared/launcher'
import Home from './components/Home'
import type { Page } from './components/Home'
import Icon, { Avatar, BrandMark } from './components/Icon'
import Account from './components/Account'
import Downloads from './components/Downloads'
import Preferences from './components/Preferences'
import More from './components/More'
import Instances from './components/Instances'
import Multiplayer from './components/Multiplayer'
import TaskList from './components/TaskList'

const pages: Record<Page, { label: string; icon: string }> = {
  home: { label: '启动台', icon: 'home' },
  versions: { label: '版本管理', icon: 'stack' },
  downloads: { label: '下载中心', icon: 'download' },
  multiplayer: { label: '多人联机', icon: 'network' },
  tasks: { label: '任务中心', icon: 'tasks' },
  settings: { label: '设置', icon: 'settings' },
  more: { label: '更多', icon: 'more' }
}
function explain(e: unknown): string {
  return String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    ''
  )
}
function App(): React.JSX.Element {
  const [state, setState] = useState<LauncherState | null>(null)
  const [page, setPage] = useState<Page>('home')
  const [account, setAccount] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null)
  const [launching, setLaunching] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    let alive = true,
      received = false
    const offGame = window.api.onGameError((text) => setNotice({ text, error: true }))
    const off = window.api.onState((data) => {
      received = true
      setState(data)
    })
    window.api
      .getState()
      .then((data) => {
        if (alive && !received) setState(data)
      })
      .catch((e) => setFailure(explain(e)))
    return () => {
      alive = false
      offGame()
      off()
    }
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), notice.error ? 9000 : 3300)
    return () => window.clearTimeout(timer)
  }, [notice])
  const install = useCallback(async (id: string, loader?: 'fabric' | 'quilt') => {
    await window.api.installVersion(id, loader)
    setNotice({ text: '安装完成，已选中新实例。', error: false })
  }, [])
  async function launch(server?: string): Promise<void> {
    setLaunching(true)
    try {
      await window.api.launch(server)
      setNotice({ text: '游戏进程已启动。', error: false })
    } catch (e) {
      setNotice({ text: explain(e), error: true })
    } finally {
      setLaunching(false)
    }
  }
  async function refresh(): Promise<void> {
    setRefreshing(true)
    try {
      await window.api.refresh()
      setNotice({ text: '已刷新本地版本和运行环境。', error: false })
    } catch (e) {
      setNotice({ text: explain(e), error: true })
    } finally {
      setRefreshing(false)
    }
  }
  async function installJava(
    major = state?.versions.find((v) => v.id === state.selected)?.javaMajor ?? 21
  ): Promise<void> {
    setPage('tasks')
    try {
      await window.api.installJava(major)
      setNotice({ text: 'Java 安装完成。', error: false })
    } catch (e) {
      setNotice({ text: explain(e), error: true })
    }
  }
  if (!state)
    return (
      <main className="loading-screen">
        <BrandMark />
        <h2>{failure ? '启动器加载失败' : '正在打开启动台…'}</h2>
        {failure && <p role="alert">{failure}</p>}
      </main>
    )
  const busy = state.tasks.some((t) => t.status === 'running')
  function navGroup(label: string, items: Page[]): React.JSX.Element {
    return (
      <div className="nav-group">
        <p>{label}</p>
        {items.map((k) => (
          <button
            key={k}
            aria-current={page === k ? 'page' : undefined}
            className={page === k ? 'active' : ''}
            onClick={() => setPage(k)}
          >
            <Icon name={pages[k].icon} />
            <span>{pages[k].label}</span>
            {k === 'tasks' && busy && <i className="nav-dot" />}
          </button>
        ))}
      </div>
    )
  }
  return (
    <div
      className={'launcher platform-' + window.api.platform}
      style={{ '--accent': state.settings.accent } as CSSProperties}
    >
      <aside className="app-sidebar">
        <div className="sidebar-brand">
          <BrandMark />
          <div>
            <strong>PCL 方境</strong>
            <small>第三方重构版</small>
          </div>
        </div>
        <nav aria-label="主导航">
          {navGroup('工作台', ['home', 'versions', 'downloads', 'multiplayer'])}
          {navGroup('启动器', ['tasks', 'settings', 'more'])}
        </nav>
        <button className="account-switch" onClick={() => setAccount(true)}>
          <Avatar />
          <span>
            <strong>{state.microsoft || state.username}</strong>
            <small>
              <i />
              {state.microsoft ? '微软账户' : '离线账户'}
            </small>
          </span>
          <Icon name="swap" size={16} />
        </button>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <div className="crumb">
            <Icon name="more" size={15} />
            <span>
              {['home', 'versions', 'downloads', 'multiplayer'].includes(page)
                ? '工作台'
                : '启动器'}
            </span>
            <Icon name="chevron" size={12} />
            <strong>{pages[page].label}</strong>
          </div>
          <div className="window-side">
            <button className="top-status" onClick={() => setPage('tasks')}>
              <i />
              {busy ? '任务进行中' : '启动器就绪'}
            </button>
            {window.api.platform !== 'darwin' && (
              <div className="window-controls">
                {(['minimize', 'maximize', 'close'] as const).map((a, i) => (
                  <button
                    key={a}
                    aria-label={['最小化', '最大化或还原', '关闭'][i]}
                    onClick={() => void window.api.controlWindow(a)}
                  >
                    <Icon name={a} size={14} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>
        <div className="page-scroll" key={page}>
          <div className="page-inner">
            <div className="page-heading">
              <h1>{pages[page].label}</h1>
              {page === 'home' && (
                <button
                  className="refresh-button"
                  onClick={() => void refresh()}
                  disabled={refreshing}
                >
                  <Icon name="refresh" size={14} />
                  {refreshing ? '正在刷新' : '刷新'}
                </button>
              )}
            </div>
            {page === 'home' && (
              <Home
                state={state}
                navigate={setPage}
                launching={launching}
                launch={() => void launch()}
                installJava={() => void installJava()}
              />
            )}
            {page === 'versions' && (
              <Instances state={state} onDownloads={() => setPage('downloads')} onLaunch={launch} />
            )}
            {page === 'multiplayer' && (
              <Multiplayer
                state={state}
                onDownloads={() => setPage('downloads')}
                onLaunch={launch}
              />
            )}
            {page === 'downloads' && (
              <Downloads
                installedIds={state.versions.map((v) => v.id)}
                loadVersions={window.api.listVersions}
                onInstall={install}
                onImportPack={window.api.importPack}
                busy={busy}
              />
            )}
            {page === 'tasks' && (
              <TaskList
                tasks={state.tasks}
                onDownloads={() => setPage('downloads')}
                cancel={() =>
                  void window.api
                    .cancelInstall()
                    .catch((e) => setNotice({ text: explain(e), error: true }))
                }
              />
            )}
            {page === 'settings' && (
              <Preferences
                settings={state.settings}
                currentJava={state.java}
                requiredJava={state.versions.find((v) => v.id === state.selected)?.javaMajor ?? 21}
                onInstallJava={installJava}
                onSave={window.api.saveSettings}
                onPickDirectory={window.api.pickDirectory}
                onPickJava={window.api.pickJava}
                onDetectJava={window.api.detectJava}
              />
            )}
            {page === 'more' && (
              <More
                gameDir={state.settings.gameDir}
                logs={state.logs}
                onRefresh={window.api.refresh}
                onOpenDirectory={window.api.openDirectory}
                onOpenExternal={window.api.openExternal}
              />
            )}
          </div>
        </div>
      </main>
      {account && <Account state={state} onClose={() => setAccount(false)} />}
      {notice && (
        <div
          role={notice.error ? 'alert' : 'status'}
          className={'toast ' + (notice.error ? 'error' : '')}
        >
          <Icon name={notice.error ? 'info' : 'check'} size={17} />
          <span>{notice.text}</span>
          <button className="icon-btn" onClick={() => setNotice(null)} aria-label="关闭提示">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </div>
  )
}
export default App
