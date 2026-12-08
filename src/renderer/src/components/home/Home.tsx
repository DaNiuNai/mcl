import type { LauncherState } from '@shared/launcher'
import type { Page } from '@renderer/navigation'
import {
  ArrowRight,
  Coffee,
  Cpu,
  Download,
  Folder,
  Layers,
  ListChecks,
  Play,
  Settings
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Badge } from '@renderer/components/ui/badge'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@renderer/components/ui/card'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle
} from '@renderer/components/ui/item'
import { pages } from '@renderer/navigation'
import landscape from '@renderer/assets/ridge.png'
import CustomHome from './CustomHome'

interface Props {
  state: LauncherState
  navigate: (page: Page) => void
  launch: () => void
  launching: boolean
  installJava: () => void
}
export default function Home({
  state,
  navigate,
  launch,
  launching,
  installJava
}: Props): React.JSX.Element {
  const cards = [
    { page: 'versions', title: '版本管理', desc: '查看和切换本地实例' },
    { page: 'downloads', title: '下载中心', desc: '安装游戏与扩展资源' },
    { page: 'multiplayer', title: '多人联机', desc: '加入服务器或局域网' }
  ] as const
  const availableCards = cards.filter((c) => !state.appearance.hidden.includes(c.page))
  const task = state.tasks.find((t) => t.status === 'running')
  const selected = state.versions.find((v) => v.id === state.selected && !v.error)
  const showVersions = !state.appearance.hidden.includes('versions')
  const showTasks = !state.appearance.hidden.includes('tasks')
  const showDownloads = !state.appearance.hidden.includes('downloads')
  const action = task
    ? showTasks
      ? '查看安装进度'
      : '任务进行中'
    : launching
      ? '正在启动…'
      : selected
        ? '启动游戏'
        : showDownloads
          ? '安装游戏'
          : '选择游戏目录'
  function primary(): void {
    if (task) navigate('tasks')
    else if (selected) launch()
    else navigate(showDownloads ? 'downloads' : 'settings')
  }
  const ActionIcon = task ? ListChecks : selected ? Play : Download
  const background = state.appearance.background
    ? 'mcl-media://background/' + encodeURIComponent(state.appearance.background)
    : landscape
  return (
    <div className="grid gap-5">
      <Card
        className="grid gap-0 overflow-hidden py-0 md:grid-cols-[1.2fr_1fr]"
        aria-label="Minecraft Java 版启动面板"
      >
        <div className="flex flex-col items-start justify-center gap-4 p-6 lg:p-8">
          <Badge variant="secondary">Java Edition</Badge>
          <h2 className="text-4xl font-semibold tracking-tight">Minecraft</h2>
          <p className="text-sm text-muted-foreground">
            {selected
              ? '当前实例 · ' + selected.id
              : '安装第一个游戏版本，或在设置中选择已有游戏目录。'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={primary} disabled={launching || Boolean(task && !showTasks)}>
              <ActionIcon data-icon="inline-start" />
              {action}
            </Button>
            {showVersions && (
              <Button variant="outline" onClick={() => navigate('versions')}>
                <Layers data-icon="inline-start" />
                选择版本
              </Button>
            )}
          </div>
        </div>
        <div className="relative min-h-36 overflow-hidden">
          <img src={background} alt="" className="absolute inset-0 size-full object-cover" />
        </div>
      </Card>
      {(state.appearance.useRemote ? state.appearance.homeUrl : state.appearance.homeFile) && (
        <CustomHome
          source={state.appearance.useRemote ? state.appearance.homeUrl : state.appearance.homeFile}
        />
      )}
      {availableCards.length > 0 && (
        <section className="grid gap-3" aria-label="快捷入口">
          <h2 className="text-base font-semibold">快捷入口</h2>
          <ItemGroup className="grid gap-3 sm:grid-cols-3">
            {availableCards.map((card) => {
              const Icon = pages[card.page].icon
              return (
                <Item
                  key={card.page}
                  variant="outline"
                  className="h-auto justify-start whitespace-normal text-left"
                  render={
                    <Button variant="outline" type="button" onClick={() => navigate(card.page)} />
                  }
                >
                  <ItemMedia variant="icon">
                    <Icon />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{card.title}</ItemTitle>
                    <ItemDescription>{card.desc}</ItemDescription>
                  </ItemContent>
                </Item>
              )
            })}
          </ItemGroup>
        </section>
      )}
      <Card>
        <CardHeader>
          <CardTitle>运行环境</CardTitle>
          <CardAction>
            <Button variant="ghost" size="sm" onClick={() => navigate('settings')}>
              <Settings data-icon="inline-start" />
              启动设置
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <ItemGroup className="divide-y">
            <Item>
              <ItemMedia variant="icon">
                <Coffee />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>Java 运行时</ItemTitle>
                <ItemDescription className="break-all">
                  {state.java?.path || '尚未检测到可用的 Java'}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                {state.java && (!selected || state.java.major >= selected.javaMajor) ? (
                  <Badge variant="secondary">Java {state.java.major}</Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={Boolean(task)}
                    onClick={selected ? installJava : () => navigate('settings')}
                  >
                    {selected ? '安装 Java ' + selected.javaMajor : '配置 Java'}
                  </Button>
                )}
              </ItemActions>
            </Item>
            <Item>
              <ItemMedia variant="icon">
                <Folder />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>游戏目录</ItemTitle>
                <ItemDescription className="break-all">{state.settings.gameDir}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button variant="ghost" size="sm" onClick={() => navigate('settings')}>
                  管理
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </ItemActions>
            </Item>
            <Item>
              <ItemMedia variant="icon">
                <Cpu />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>游戏内存</ItemTitle>
                <ItemDescription>Java 最大堆内存</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Badge variant="outline">
                  {Number((state.settings.memoryMb / 1024).toFixed(2))} GB
                </Badge>
              </ItemActions>
            </Item>
          </ItemGroup>
        </CardContent>
      </Card>
    </div>
  )
}
