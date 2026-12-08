import { randomUUID } from 'node:crypto'
import { meter } from './network'
import type { Progress } from '../game/install'
import type { InstallTask } from '../../shared/launcher'
type Work = (progress: Progress, signal: AbortSignal) => Promise<string | void>
interface Job {
  task: InstallTask
  work: Work
  transfer: boolean
  abort: AbortController
  resolve: () => void
  reject: (e: unknown) => void
}
export class TaskQueue {
  private jobs: Job[] = []
  private running = new Set<Job>()
  constructor(
    private hooks: {
      add: (t: InstallTask) => void
      update: (save: boolean) => void
      installed: (id: string) => Promise<void>
      log: (s: string) => void
    }
  ) {}
  get busy(): boolean {
    return this.jobs.length + this.running.size > 0
  }
  cancel(id?: string): void {
    const job = [...this.running, ...this.jobs].find((j) => !id || j.task.id === id)
    if (!job) return
    job.abort.abort(new Error('已取消任务'))
    if (!this.running.has(job)) {
      this.jobs = this.jobs.filter((j) => j !== job)
      Object.assign(job.task, { status: 'cancelled', stage: '已取消任务' })
      this.hooks.update(true)
      job.reject(job.abort.signal.reason)
    }
  }
  stop(): void {
    for (const j of [...this.jobs, ...this.running]) this.cancel(j.task.id)
  }
  add(label: string, work: Work, loader?: InstallTask['loader'], transfer = false): Promise<void> {
    const task: InstallTask = {
      id: randomUUID(),
      version: label,
      loader,
      status: 'queued',
      stage: '等待开始',
      completed: 0,
      total: 0,
      time: new Date().toISOString(),
      steps: []
    }
    return new Promise((resolve, reject) => {
      this.jobs.push({ task, work, transfer, abort: new AbortController(), resolve, reject })
      this.hooks.add(task)
      this.hooks.update(true)
      this.pump()
    })
  }
  private pump(): void {
    const jobs = [...this.running]
    if (jobs.length >= 3) return
    const i = this.jobs.findIndex((j) => j.transfer || !jobs.some((x) => !x.transfer))
    if (i < 0) return
    const [job] = this.jobs.splice(i, 1)
    this.running.add(job)
    void this.execute(job)
      .finally(() => {
        this.running.delete(job)
        this.pump()
      })
      .then(job.resolve, job.reject)
    this.pump()
  }
  private async execute(job: Job): Promise<void> {
    const { task, abort } = job
    const metrics = { bytes: 0, workers: 0 }
    let bytes = 0,
      time = Date.now(),
      last = 0
    const tick = (): void => {
      const now = Date.now()
      if (now - time >= 500) {
        task.speed = Math.round(((metrics.bytes - bytes) * 1000) / (now - time))
        bytes = metrics.bytes
        time = now
      }
      task.bytes = metrics.bytes
      task.workers = metrics.workers
      if (now - last >= 120) {
        last = now
        this.hooks.update(false)
      }
    }
    task.status = 'running'
    this.hooks.log('开始任务 · ' + task.version)
    const timer = setInterval(tick, 600)
    try {
      const id = await meter.run(metrics, () =>
        job.work((p) => {
          if (task.steps?.at(-1) !== p.stage) task.steps?.push(p.stage)
          Object.assign(task, p)
          tick()
        }, abort.signal)
      )
      if (id) await this.hooks.installed(id)
      Object.assign(task, { status: 'complete', stage: '已完成', completed: 1, total: 1 })
      this.hooks.log('任务完成 · ' + task.version)
    } catch (e) {
      task.status = abort.signal.aborted ? 'cancelled' : 'failed'
      task.stage = abort.signal.aborted ? '已取消任务' : e instanceof Error ? e.message : String(e)
      this.hooks.log(task.version + ' · ' + task.stage)
      throw new Error(task.stage, { cause: e })
    } finally {
      clearInterval(timer)
      task.bytes = metrics.bytes
      task.workers = 0
      task.speed = 0
      this.hooks.update(true)
    }
  }
}
