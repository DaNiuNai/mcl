import type { InstallTask } from '@shared/launcher'
import Icon from '@renderer/components/common/Icon'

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
    <section className="task-panel">
      {active.length > 0 && (
        <div className="extras-row task-summary">
          <strong>{active.length} 项进行中</strong>
          <span>{tasks.filter((t) => t.status === 'queued').length} 项排队</span>
          <span>{(active.reduce((n, t) => n + (t.speed ?? 0), 0) / 1024).toFixed(0)} KiB/s</span>
          <span>{active.reduce((n, t) => n + (t.workers ?? 0), 0)} 个传输线程</span>
        </div>
      )}
      {tasks.length === 0 ? (
        <div className="empty-panel">
          <span className="empty-icon">
            <Icon name="tasks" size={28} />
          </span>
          <h2>暂无安装任务</h2>
          <p>游戏与运行时的安装进度会显示在这里。</p>
          <button className="primary-btn" onClick={onDownloads}>
            前往下载中心 <Icon name="arrow" size={15} />
          </button>
        </div>
      ) : (
        tasks.map((t, i) => (
          <article className="task-card" key={t.time + i}>
            <div className="task-top">
              <span className="env-icon">
                <Icon name={t.status === 'complete' ? 'check' : 'download'} />
              </span>
              <div>
                <strong>
                  {t.version}
                  {t.loader === 'quilt' ? ' · Quilt' : t.loader ? ' · Fabric' : ''}
                </strong>
                <small>{new Date(t.time).toLocaleString('zh-CN')}</small>
              </div>
              <span className={'status-pill ' + (t.status === 'complete' ? 'green' : '')}>
                {states[t.status]}
              </span>
            </div>
            <p>{t.stage}</p>
            {!!t.steps?.length && (
              <details>
                <summary>任务步骤</summary>
                <ol>
                  {t.steps.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ol>
              </details>
            )}
            {(t.status === 'queued' || t.status === 'running') && (
              <>
                <progress value={t.total ? t.completed : undefined} max={t.total || 1} />
                <div className="task-bottom">
                  <small>
                    {t.total
                      ? `${t.completed} / ${t.total}（剩余 ${Math.max(0, t.total - t.completed)}）`
                      : '正在准备…'}{' '}
                    · {((t.speed ?? 0) / 1024).toFixed(0)} KiB/s · {t.workers ?? 0} 个传输线程
                  </small>
                  <button className="text-btn" onClick={() => cancel(t.id)}>
                    取消任务
                  </button>
                </div>
              </>
            )}
          </article>
        ))
      )}
    </section>
  )
}
