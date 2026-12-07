import type { LauncherState } from '../../../shared/launcher'
import Icon from './Icon'
import QuickArt from './QuickArt'

export type Page = 'home' | 'versions' | 'downloads' | 'multiplayer' | 'tasks' | 'settings' | 'more'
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
  const task = state.tasks.find((t) => t.status === 'running')
  const selected = state.versions.find((v) => v.id === state.selected)
  return (
    <div className="home-page">
      <section className="landscape-hero" aria-label="Minecraft Java 版启动面板">
        <div className="hero-content">
          <div className="hero-edition">
            <span className="edition-mark">◈</span> JAVA EDITION
          </div>
          <h2>Minecraft</h2>
          <p>
            {selected
              ? `当前实例 · ${selected.id}`
              : '安装第一个游戏版本，或在设置中选择已有游戏目录。'}
          </p>
          <div className="hero-actions">
            <button
              className="hero-primary"
              onClick={() =>
                task ? navigate('tasks') : selected ? launch() : navigate('downloads')
              }
              disabled={launching}
            >
              <Icon name={task ? 'tasks' : selected ? 'play' : 'download'} size={17} />
              {task ? '查看安装进度' : launching ? '正在启动…' : selected ? '启动游戏' : '安装游戏'}
            </button>
            <button className="hero-secondary" onClick={() => navigate('versions')}>
              <Icon name="stack" size={16} />
              选择版本
            </button>
          </div>
        </div>
      </section>
      <section>
        <div className="section-heading">
          <h2>快捷入口</h2>
        </div>
        <div className="quick-grid">
          {cards.map((c) => (
            <button className="quick-card" key={c.page} onClick={() => navigate(c.page)}>
              <QuickArt kind={c.page} />
              <span>
                <strong>{c.title}</strong>
                <small>{c.desc}</small>
              </span>
              <Icon name="chevron" size={15} />
            </button>
          ))}
        </div>
      </section>
      <section>
        <div className="section-heading">
          <h2>运行环境</h2>
          <button className="text-btn" onClick={() => navigate('settings')}>
            启动设置 <Icon name="chevron" size={13} />
          </button>
        </div>
        <div className="environment-card">
          <div className="environment-row">
            <span className="env-icon">
              <Icon name="java" />
            </span>
            <span className="env-name">
              <strong>Java 运行时</strong>
              <small>{state.java?.path || '尚未检测到可用的 Java'}</small>
            </span>
            {state.java && (!selected || state.java.major >= selected.javaMajor) ? (
              <span className="status-pill green">
                <i />
                Java {state.java.major}
              </span>
            ) : (
              <button
                className="inline-btn"
                disabled={Boolean(task)}
                onClick={selected ? installJava : () => navigate('settings')}
              >
                {selected ? '安装 Java ' + selected.javaMajor : '配置 Java'}{' '}
                <Icon name={selected ? 'download' : 'chevron'} size={13} />
              </button>
            )}
          </div>
          <div className="environment-row">
            <span className="env-icon">
              <Icon name="folder" />
            </span>
            <span className="env-name">
              <strong>游戏目录</strong>
              <small title={state.settings.gameDir}>{state.settings.gameDir}</small>
            </span>
            <button className="text-btn env-action" onClick={() => navigate('settings')}>
              管理 <Icon name="chevron" size={13} />
            </button>
          </div>
          <div className="environment-row">
            <span className="env-icon">
              <Icon name="memory" />
            </span>
            <span className="env-name">
              <strong>游戏内存</strong>
              <small>Java 最大堆内存</small>
            </span>
            <span className="value-label">
              {Number((state.settings.memoryMb / 1024).toFixed(2))} GB
            </span>
          </div>
        </div>
      </section>
    </div>
  )
}
