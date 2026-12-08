import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator
} from './components/ui/breadcrumb'
import { useCallback, useEffect, useState } from 'react'
import type { LauncherState } from '@shared/launcher'
import Home from './components/home/Home'
import InventoryBlock from './components/common/InventoryBlock'
import { useInterfaceSounds } from './hooks/use-interface-sounds'
import { pages, type Page } from './navigation'
import {
  ArrowRightLeft,
  Blocks,
  Minus,
  Pause,
  Play,
  RefreshCw,
  Square,
  UserRound,
  X
} from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from './components/ui/avatar'
import { Button } from './components/ui/button'
import { Spinner } from './components/ui/spinner'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator
} from './components/ui/sidebar'
import { toast } from './components/ui/toast'
import logo from './assets/grass-block.png'
import Account from './components/accounts/Account'
import Downloads from './components/downloads/Downloads'
import Preferences from './components/settings/Preferences'
import More from './components/more/More'
import Instances from './components/instances/Instances'
import Multiplayer from './components/multiplayer/Multiplayer'
import TaskList from './components/downloads/TaskList'

function explain(e: unknown): string {
  return String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    ''
  )
}
function notify({ text, error }: { text: string; error: boolean }): void {
  toast.add({ title: text, type: error ? 'error' : 'success', timeout: error ? 9000 : 3300 })
}

function App(): React.JSX.Element {
  const [state, setState] = useState<LauncherState | null>(null)
  useInterfaceSounds(state?.settings.interfaceSounds === true)
  const [requestedPage, setPage] = useState<Page>('home')
  const page = state?.appearance.hidden.includes(requestedPage) ? 'home' : requestedPage
  const [account, setAccount] = useState(false)
  const [launching, setLaunching] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [avatar, setAvatar] = useState('')
  useEffect(() => {
    let live = true
    window.api
      .skinAvatar()
      .then((s) => {
        if (live) setAvatar(s)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [state?.microsoft, state?.username, state?.third?.uuid, account])
  const [dropTab, setDropTab] = useState('')
  const [mediaPaused, setMediaPaused] = useState(false)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    let alive = true,
      received = false
    const offNotice = window.api.onNotice((text) => notify({ text, error: false }))
    const offGame = window.api.onGameError((text) => notify({ text, error: true }))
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
      offNotice()
      offGame()
      off()
    }
  }, [])
  const install = useCallback(async (id: string, loader?: 'fabric' | 'quilt') => {
    await window.api.installVersion(id, loader)
    notify({ text: '安装完成，已选中新实例。', error: false })
  }, [])
  async function launch(server?: string): Promise<void> {
    setLaunching(true)
    try {
      await window.api.launch(server)
      notify({ text: '游戏进程已启动。', error: false })
    } catch (e) {
      notify({ text: explain(e), error: true })
    } finally {
      setLaunching(false)
    }
  }
  async function refresh(): Promise<void> {
    setRefreshing(true)
    try {
      await window.api.refresh()
      notify({ text: '已刷新本地版本和运行环境。', error: false })
    } catch (e) {
      notify({ text: explain(e), error: true })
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
      notify({ text: 'Java 安装完成。', error: false })
    } catch (e) {
      notify({ text: explain(e), error: true })
    }
  }
  useEffect(() => {
    if (!state) return
    document.title = state.appearance.title
  }, [state?.appearance.title, state])
  useEffect(() => {
    const over = (e: DragEvent): void => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const drop = (e: DragEvent): void => {
      if (!e.dataTransfer?.files.length) return
      e.preventDefault()
      void window.api
        .dropFiles(Array.from(e.dataTransfer.files))
        .then((text) => {
          notify({ text, error: false })
          if (text === '诊断报告') {
            setDropTab(String(Date.now()))
            setPage('more')
          }
        })
        .catch((e) => notify({ text: explain(e), error: true }))
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])
  const accent = state?.settings.accent
  useEffect(() => {
    if (!accent) return
    const theme = document.documentElement.style
    theme.setProperty('--launcher-accent', accent)
    return () => {
      theme.removeProperty('--launcher-accent')
    }
  }, [accent])
  if (!state)
    return (
      <main className="flex h-svh flex-col items-center justify-center gap-4 bg-background">
        <img src={logo} alt="" className="size-16 [image-rendering:pixelated]" />
        <h1 className="text-lg font-semibold">{failure ? '启动器加载失败' : '正在打开启动台…'}</h1>
        {failure ? (
          <p role="alert" className="text-destructive">
            {failure}
          </p>
        ) : (
          <Spinner />
        )}
      </main>
    )
  const busy = state.tasks.some((t) => t.status === 'running')
  const accountName = state.third?.name || state.microsoft || state.username
  const groups: { label: string; items: Page[] }[] = [
    { label: '工作台', items: ['home', 'versions', 'downloads', 'multiplayer'] },
    { label: '启动器', items: ['tasks', 'settings', 'more'] }
  ]
  return (
    <SidebarProvider className="h-svh min-h-0 overflow-hidden">
      {state.appearance.music && !mediaPaused && (
        <audio
          autoPlay
          loop
          key={state.appearance.music}
          ref={(el) => {
            if (el) el.volume = state.appearance.volume
          }}
          src={'mcl-media://music/' + encodeURIComponent(state.appearance.music)}
        />
      )}
      <Sidebar collapsible="none" className="w-44 shrink-0 border-r lg:w-52">
        <SidebarHeader
          className={
            window.api.platform === 'darwin'
              ? 'px-4 pt-11 pb-5 [-webkit-app-region:drag]'
              : 'px-4 py-5 [-webkit-app-region:drag]'
          }
        >
          <div className="flex min-w-0 items-center gap-2">
            <img src={logo} alt="" className="size-10 shrink-0 [image-rendering:pixelated]" />
            <strong className="truncate text-lg font-extrabold" title={state.appearance.title}>
              {state.appearance.title}
            </strong>
          </div>
        </SidebarHeader>
        <SidebarContent className="px-1 pt-2">
          <nav aria-label="主导航">
            {groups.map(({ label, items }) => (
              <SidebarGroup key={label}>
                <SidebarGroupLabel>{label}</SidebarGroupLabel>
                <SidebarMenu>
                  {items
                    .filter((key) => !state.appearance.hidden.includes(key))
                    .map((key) => {
                      const { icon, label } = pages[key]
                      return (
                        <SidebarMenuItem key={key}>
                          <SidebarMenuButton
                            isActive={page === key}
                            aria-current={page === key ? 'page' : undefined}
                            onClick={() => setPage(key)}
                          >
                            <span
                              className="grid size-7 shrink-0 place-items-center"
                              aria-hidden="true"
                            >
                              {icon ? (
                                <img className="item-sprite" src={icon} alt="" />
                              ) : (
                                <InventoryBlock block="crafting_table" />
                              )}
                            </span>
                            <span>{label}</span>
                            {key === 'tasks' && busy && <Spinner className="ml-auto" />}
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      )
                    })}
                </SidebarMenu>
              </SidebarGroup>
            ))}
          </nav>
        </SidebarContent>
        <SidebarSeparator />
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                data-interface-sound="open"
                onClick={() => setAccount(true)}
                aria-label={'玩家账户 · ' + accountName}
              >
                <Avatar>
                  <AvatarImage
                    src={avatar || undefined}
                    alt=""
                    className="[image-rendering:pixelated]"
                  />
                  <AvatarFallback>
                    <UserRound />
                  </AvatarFallback>
                </Avatar>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <strong className="truncate">{accountName}</strong>
                  <small className="text-muted-foreground">
                    {state.third ? '第三方账户' : state.microsoft ? '微软账户' : '离线账户'}
                  </small>
                </span>
                <ArrowRightLeft />
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-w-0">
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b bg-sidebar px-5 lg:px-7 [-webkit-app-region:drag]">
          <Breadcrumb aria-label="当前位置">
            <BreadcrumbList>
              <BreadcrumbItem>
                <Blocks aria-hidden="true" className="size-3.5" />
                {['home', 'versions', 'downloads', 'multiplayer'].includes(page)
                  ? '工作台'
                  : '启动器'}
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{pages[page].label}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <div className="flex items-center gap-1 [-webkit-app-region:no-drag]">
            {state.appearance.music && (
              <Button variant="ghost" size="sm" onClick={() => setMediaPaused(!mediaPaused)}>
                {mediaPaused ? <Play /> : <Pause />}
                {mediaPaused ? '播放音乐' : '暂停音乐'}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={state.appearance.hidden.includes('tasks')}
              onClick={() => setPage('tasks')}
            >
              {busy ? <Spinner /> : <span aria-hidden="true" className="status-light" />}
              {busy ? '任务进行中' : '启动器就绪'}
            </Button>
            {window.api.platform !== 'darwin' && (
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="最小化"
                  onClick={() => void window.api.controlWindow('minimize')}
                >
                  <Minus />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="最大化或还原"
                  onClick={() => void window.api.controlWindow('maximize')}
                >
                  <Square />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="关闭"
                  onClick={() => void window.api.controlWindow('close')}
                >
                  <X />
                </Button>
              </>
            )}
          </div>
        </header>
        <div className="workbench min-h-0 flex-1 overflow-y-auto" key={page}>
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 lg:p-7">
            <div className="flex items-center justify-between gap-3">
              <h1 className="text-2xl font-extrabold tracking-tight">{pages[page].label}</h1>
              {page === 'home' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void refresh()}
                  disabled={refreshing}
                >
                  {refreshing ? <Spinner /> : <RefreshCw />}
                  {refreshing ? '正在刷新' : '刷新'}
                </Button>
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
                busy={false}
              />
            )}
            {page === 'tasks' && (
              <TaskList
                tasks={state.tasks}
                onDownloads={() => setPage('downloads')}
                cancel={(id) =>
                  void window.api
                    .cancelInstall(id)
                    .catch((e) => notify({ text: explain(e), error: true }))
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
                key={dropTab}
                initialDiagnostic={Boolean(dropTab)}
                gameDir={state.settings.gameDir}
                logs={state.logs}
                onRefresh={window.api.refresh}
                onOpenDirectory={window.api.openDirectory}
                onOpenExternal={window.api.openExternal}
              />
            )}
          </div>
        </div>
      </SidebarInset>
      {account && <Account state={state} onClose={() => setAccount(false)} />}
    </SidebarProvider>
  )
}
export default App
