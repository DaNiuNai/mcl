import supplyChest from '@renderer/assets/supply-chest.png'
import { ChevronDown, Download, Check, ArrowRight } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Progress } from '@renderer/components/ui/progress'
import { Card, CardContent } from '@renderer/components/ui/card'
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyDescription,
  EmptyTitle,
  EmptyContent
} from '@renderer/components/ui/empty'
import { Badge } from '@renderer/components/ui/badge'
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent
} from '@renderer/components/ui/collapsible'
import type { InstallTask } from '@shared/launcher'

const states = {
  queued: '排队中',
  running: '进行中',
  complete: '已完成',
  failed: '失败',
  cancelled: '已取消'
}
export default function TaskList({
  tasks,
  onDownloads,
  cancel
}: {
  tasks: InstallTask[]
  onDownloads: () => void
  cancel: (id?: string) => void
}): React.JSX.Element {
  const active = tasks.filter((t) => t.status === 'running')
  return (
    <section className="flex min-w-0 flex-col gap-4">
      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <strong>{active.length} 项进行中</strong>
          <span>{tasks.filter((t) => t.status === 'queued').length} 项排队</span>
          <span>{(active.reduce((n, t) => n + (t.speed ?? 0), 0) / 1024).toFixed(0)} KiB/s</span>
          <span>{active.reduce((n, t) => n + (t.workers ?? 0), 0)} 个传输线程</span>
        </div>
      )}
      {tasks.length === 0 ? (
        <Empty className="border border-dashed bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <img src={supplyChest} className="empty-art" alt="" />
            </EmptyMedia>
            <EmptyTitle>暂无安装任务</EmptyTitle>
            <EmptyDescription>游戏与运行时的安装进度会显示在这里。</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={onDownloads}>
              前往下载中心 <ArrowRight size={15} aria-hidden="true" />
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        tasks.map((t, i) => (
          <Card key={t.time + i}>
            <CardContent className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
                  {t.status === 'complete' ? <Check /> : <Download />}
                </span>
                <div>
                  <strong>
                    {t.version}
                    {t.loader === 'quilt' ? ' · Quilt' : t.loader ? ' · Fabric' : ''}
                  </strong>
                  <small className="text-xs text-muted-foreground">
                    {new Date(t.time).toLocaleString('zh-CN')}
                  </small>
                </div>
                <Badge variant="secondary">{states[t.status]}</Badge>
              </div>
              <p className="text-sm leading-relaxed">{t.stage}</p>
              {!!t.steps?.length && (
                <Collapsible className="min-w-0 rounded-lg border bg-card p-3">
                  <CollapsibleTrigger
                    render={<Button variant="ghost" className="w-full justify-between" />}
                  >
                    任务步骤
                    <ChevronDown data-icon="inline-end" />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="grid gap-3 pt-3" keepMounted>
                    <ol>
                      {t.steps.map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ol>
                  </CollapsibleContent>
                </Collapsible>
              )}
              {(t.status === 'queued' || t.status === 'running') && (
                <>
                  <Progress
                    value={t.total ? t.completed : null}
                    max={t.total || 1}
                    aria-label="任务进度"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <small className="text-xs text-muted-foreground">
                      {t.total
                        ? `${t.completed} / ${t.total}（剩余 ${Math.max(0, t.total - t.completed)}）`
                        : '正在准备…'}{' '}
                      · {((t.speed ?? 0) / 1024).toFixed(0)} KiB/s · {t.workers ?? 0} 个传输线程
                    </small>
                    <Button onClick={() => cancel(t.id)} variant="ghost">
                      取消任务
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </section>
  )
}
