import type { LauncherState } from '@shared/launcher'
import type { Page } from '@renderer/navigation'
import {
  ArrowUpRight,
  Coffee,
  Cpu,
  Download,
  Folder,
  Layers,
  Box,
  ListChecks,
  Play,
  Settings
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Badge } from '@renderer/components/ui/badge'
import { Card, CardContent } from '@renderer/components/ui/card'
import InventoryBlock from '@renderer/components/common/InventoryBlock'
import landscape from '@renderer/assets/minecraft/camp.jpg'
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
    { page: 'versions', block: 'bookshelf', title: '版本管理', desc: '查看和切换本地实例' },
    { page: 'downloads', block: 'barrel', title: '下载中心', desc: '安装游戏与扩展资源' },
    { page: 'multiplayer', block: 'lodestone', title: '多人联机', desc: '加入服务器或局域网' }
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
    <div className="grid min-w-0 gap-5">
      <Card
        className="launch-banner relative isolate justify-end gap-0 py-0"
        aria-label="Minecraft Java 版启动面板"
      >
        <img className="absolute inset-0 -z-20 size-full object-cover" src={background} alt="" />
        <CardContent className="flex min-w-0 flex-col items-start gap-3 p-6 lg:p-8">
          <span className="edition-label">
            <Box aria-hidden="true" /> Java Edition
          </span>
          <h2 className="game-title">Minecraft</h2>
          <p className="banner-description max-w-full text-sm leading-relaxed" title={selected?.id}>
            {selected
              ? '当前实例 · ' + selected.id
              : '安装第一个游戏版本，或在设置中选择已有游戏目录。'}
          </p>
          <div className="mt-1 flex flex-wrap gap-2.5">
            <Button size="lg" onClick={primary} disabled={launching || Boolean(task && !showTasks)}>
              <ActionIcon data-icon="inline-start" />
              {action}
            </Button>
            {showVersions && (
              <Button size="lg" variant="outline" onClick={() => navigate('versions')}>
                <Layers data-icon="inline-start" />
                选择版本
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
      {(state.appearance.useRemote ? state.appearance.homeUrl : state.appearance.homeFile) && (
        <CustomHome
          source={state.appearance.useRemote ? state.appearance.homeUrl : state.appearance.homeFile}
        />
      )}
      {availableCards.length > 0 && (
        <section className="grid gap-3" aria-labelledby="shortcuts-heading">
          <h2 id="shortcuts-heading" className="section-heading">
            快捷入口
          </h2>
          <div className="grid grid-cols-3 gap-3">
            {availableCards.map((card) => (
              <Button
                key={card.page}
                variant="outline"
                data-destination={card.page}
                className="shortcut-tile"
                onClick={() => navigate(card.page)}
              >
                <InventoryBlock block={card.block} />
                <ArrowUpRight aria-hidden="true" className="shortcut-arrow" />
                <span className="font-bold">{card.title}</span>
                <span className="text-xs text-muted-foreground">{card.desc}</span>
              </Button>
            ))}
          </div>
        </section>
      )}
      <section className="grid min-w-0 gap-3" aria-labelledby="runtime-heading">
        <div className="flex items-center gap-3">
          <h2 id="runtime-heading" className="section-heading flex-1">
            运行环境
          </h2>
          <Button variant="ghost" size="sm" onClick={() => navigate('settings')}>
            <Settings data-icon="inline-start" />
            启动设置
          </Button>
        </div>
        <Card className="py-0">
          <CardContent className="runtime-grid grid divide-y px-0 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
            <div>
              <h3>
                <Coffee />
                Java 运行时
              </h3>
              {state.java && (!selected || state.java.major >= selected.javaMajor) ? (
                <Badge variant="secondary">Java {state.java.major}</Badge>
              ) : (
                <Button
                  variant="outline"
                  size="xs"
                  disabled={Boolean(task)}
                  onClick={selected ? installJava : () => navigate('settings')}
                >
                  {selected ? '安装 Java ' + selected.javaMajor : '配置 Java'}
                </Button>
              )}
              <small title={state.java?.path}>{state.java?.path || '尚未检测到可用的 Java'}</small>
            </div>
            <div>
              <h3>
                <Folder />
                游戏目录
              </h3>
              <Button size="xs" variant="ghost" onClick={() => navigate('settings')}>
                管理 <ArrowUpRight data-icon="inline-end" />
              </Button>
              <small title={state.settings.gameDir}>{state.settings.gameDir}</small>
            </div>
            <div>
              <h3>
                <Cpu />
                游戏内存
              </h3>
              <Badge variant="outline">
                {Number((state.settings.memoryMb / 1024).toFixed(2))} GB
              </Badge>
              <small>Java 最大堆内存</small>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
