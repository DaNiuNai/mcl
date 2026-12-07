import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import type { Settings, JavaInfo } from '../../../shared/launcher'
import Icon from './Icon'
import LaunchPreferences from './LaunchPreferences'
import NetworkPreferences from './NetworkPreferences'
import AppearancePreferences from './AppearancePreferences'
import './Prefs.css'

interface PreferencesProps {
  settings: Settings
  requiredJava?: number
  currentJava?: JavaInfo | null
  onInstallJava?: (major: number) => Promise<void>
  onSave: (patch: Partial<Settings>) => Promise<void>
  onPickDirectory: () => Promise<string | null>
  onPickJava: () => Promise<string | null>
  onDetectJava: () => Promise<JavaInfo | null>
}

type PanelIconName =
  | 'folder'
  | 'runtime'
  | 'memory'
  | 'palette'
  | 'book'
  | 'search'
  | 'filter'
  | 'check'
  | 'terminal'
  | 'heart'
  | 'info'
  | 'external'
  | 'refresh'
  | 'copy'

const icons: Partial<Record<PanelIconName, ReactNode>> = {
  palette: (
    <>
      <path d="M20.5 12.5A8.7 8.7 0 1 0 12 21c1.8 0 2.6-.8 2.6-2 0-.9-.9-1.6-.9-2.4 0-1.1.8-1.6 1.8-1.6h2.1c1.5 0 2.9-.8 2.9-2.5Z" />
      <path d="M7.5 12h.1m1.5-4h.1m4.3-1h.1m3 3h.1" strokeWidth="2.6" />
    </>
  ),
  book: (
    <>
      <path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  filter: <path d="M3 6h18M6 12h12m-9 6h6" />,
  heart: (
    <path d="M20.3 5.8a5.3 5.3 0 0 0-7.5 0l-.8.8-.8-.8a5.3 5.3 0 0 0-7.5 7.5L12 21l8.3-7.7a5.3 5.3 0 0 0 0-7.5Z" />
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M15 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3" />
    </>
  )
}

export function PanelIcon({
  name,
  size = 18
}: {
  name: PanelIconName
  size?: number
}): React.JSX.Element {
  if (!icons[name]) return <Icon name={name === 'runtime' ? 'java' : name} size={size} />
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  )
}

export function PanelCard({
  icon,
  title,
  children
}: {
  icon: PanelIconName
  title: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <section className="prefs-card">
      <h2 className="prefs-card-title">
        <span className="prefs-card-icon">
          <PanelIcon name={icon} />
        </span>
        {title}
      </h2>
      {children}
    </section>
  )
}

const blueThemes = [
  { value: '#416de2', label: '湖蓝' },
  { value: '#38638e', label: '靛蓝' },
  { value: '#207da5', label: '海蓝' }
]
const otherThemes = [
  { value: '#337a64', label: '松绿' },
  { value: '#8667ab', label: '藤紫' },
  { value: '#aa624c', label: '陶红' }
]

function MemoryAllocation({
  memoryMb,
  busy,
  onSave
}: {
  memoryMb: number
  busy: boolean
  onSave: (value: number) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(memoryMb)
  const id = useId()
  return (
    <PanelCard icon="memory" title="内存分配">
      <div className="prefs-row">
        <div className="prefs-row-label">
          <label htmlFor={id}>最大游戏内存</label>
          <p>限制 Java 堆内存的上限。更高的分配量会占用更多系统内存。</p>
        </div>
        <output htmlFor={id} className="prefs-number">
          {(draft / 1024).toLocaleString('zh-CN', { maximumFractionDigits: 2 })} <small>GB</small>
        </output>
      </div>
      <div className="prefs-memory-control">
        <div className="prefs-range">
          <input
            id={id}
            aria-valuetext={draft + ' MB'}
            type="range"
            min="512"
            max="16384"
            step="256"
            disabled={busy}
            value={draft}
            onChange={(event) => setDraft(Number(event.target.value))}
          />
          <div>
            <span>512 MB</span>
            <span>16 GB</span>
          </div>
        </div>
        <button
          className="prefs-button"
          disabled={busy || draft === memoryMb}
          onClick={() => onSave(draft)}
        >
          应用
        </button>
      </div>
    </PanelCard>
  )
}

export default function Preferences({
  settings,
  requiredJava,
  currentJava,
  onInstallJava,
  onSave,
  onPickDirectory,
  onPickJava,
  onDetectJava
}: PreferencesProps): React.JSX.Element {
  const [tab, setTab] = useState<'launch' | 'advanced' | 'network' | 'appearance'>('launch')
  const [busy, setBusy] = useState('')
  const [outcome, setOutcome] = useState({ text: '', error: false })
  const [detected, setDetected] = useState<JavaInfo | null>()
  const runtime = currentJava === undefined ? detected : currentJava
  const themes = navigator.platform.startsWith('Win') ? blueThemes : [...blueThemes, ...otherThemes]
  const selectedTheme = themes.find(
    (theme) => theme.value.toLowerCase() === settings.accent.toLowerCase()
  )

  async function run(action: string, task: () => Promise<string | undefined>): Promise<void> {
    setBusy(action)
    setOutcome({ text: '', error: false })
    try {
      const message = await task()
      if (message) setOutcome({ text: message, error: false })
    } catch (error) {
      setOutcome({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally {
      setBusy('')
    }
  }

  function save(patch: Partial<Settings>, message: string): void {
    void run('save', async () => {
      await onSave(patch)
      return message
    })
  }

  function choose(kind: 'gameDir' | 'javaPath'): void {
    void run(kind, async () => {
      const path = await (kind === 'gameDir' ? onPickDirectory() : onPickJava())
      if (!path) return
      await onSave({ [kind]: path })
      if (kind === 'javaPath') setDetected(undefined)
      return kind === 'gameDir' ? '游戏目录已更新。' : '已保存 Java 路径。'
    })
  }

  function detectJava(): void {
    void run('detect', async () => {
      setDetected(await onDetectJava())
      return undefined
    })
  }

  return (
    <section className="prefs-page" aria-label="设置">
      <nav className="prefs-tabs" aria-label="设置分类">
        {(
          [
            { id: 'launch', label: '启动设置' },
            { id: 'advanced', label: '启动选项' },
            { id: 'network', label: '下载与网络' },
            { id: 'appearance', label: '个性化' }
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            aria-current={tab === item.id ? 'page' : undefined}
            onClick={() => {
              setTab(item.id)
              setOutcome({ text: '', error: false })
            }}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div className="prefs-sections">
        {tab === 'launch' ? (
          <>
            <PanelCard icon="folder" title="游戏目录">
              <div className="prefs-path-control">
                <code title={settings.gameDir}>{settings.gameDir || '尚未选择游戏目录'}</code>
                <button
                  className="prefs-button"
                  disabled={!!busy}
                  onClick={() => choose('gameDir')}
                >
                  更改目录
                </button>
              </div>
              <div className="prefs-row with-divider">
                <div className="prefs-row-label">
                  <span id="prefs-isolate">版本隔离</span>
                  <p id="prefs-isolate-note">每个版本使用独立的存档、模组和游戏设置。</p>
                </div>
                <button
                  role="switch"
                  aria-checked={settings.isolated}
                  aria-labelledby="prefs-isolate"
                  aria-describedby="prefs-isolate-note"
                  className="prefs-switch"
                  disabled={!!busy}
                  onClick={() =>
                    save(
                      { isolated: !settings.isolated },
                      settings.isolated ? '已关闭版本隔离。' : '已开启版本隔离。'
                    )
                  }
                >
                  <span />
                </button>
              </div>
            </PanelCard>
            <PanelCard icon="runtime" title="Java 运行环境">
              <div className="prefs-row">
                <div className="prefs-row-label">
                  <span>{settings.javaPath ? '指定 Java' : '自动选择 Java'}</span>
                  <p>
                    {settings.javaPath
                      ? '启动时使用所选的可执行文件。'
                      : '启动时检测本机可用的 Java 运行环境。'}
                  </p>
                </div>
                <div className="prefs-actions">
                  <button className="prefs-button" disabled={!!busy} onClick={detectJava}>
                    {busy === 'detect' ? '检测中…' : '检测 Java'}
                  </button>
                  <button
                    className="prefs-button"
                    disabled={!!busy}
                    onClick={() => choose('javaPath')}
                  >
                    手动选择
                  </button>
                </div>
              </div>
              {settings.javaPath && (
                <div className="prefs-path-control with-divider">
                  <code>{settings.javaPath}</code>
                  <button
                    className="prefs-link"
                    disabled={!!busy}
                    onClick={() => {
                      setDetected(undefined)
                      save({ javaPath: '' }, '已恢复自动选择 Java。')
                    }}
                  >
                    恢复自动选择
                  </button>
                </div>
              )}
              {requiredJava && onInstallJava && (
                <div className="prefs-row with-divider">
                  <div className="prefs-row-label">
                    <span>匹配游戏的 Java</span>
                    <p>推荐使用 Java {requiredJava}。安装完成后会自动选用该运行时。</p>
                  </div>
                  <button
                    className="prefs-button"
                    disabled={!!busy}
                    onClick={() =>
                      void run('install-java', async () => {
                        await onInstallJava(requiredJava)
                        return undefined
                      })
                    }
                  >
                    {busy === 'install-java' ? '正在安装…' : '安装 Java ' + requiredJava}
                  </button>
                </div>
              )}
              {runtime === null && (
                <div className="prefs-detection missing" role="status">
                  <PanelIcon name="info" />
                  <span>
                    未检测到可用的 Java。
                    {onInstallJava && requiredJava
                      ? '可安装推荐版本，也可手动选择现有 Java。'
                      : '请安装匹配的运行时，或手动选择现有 Java。'}
                  </span>
                </div>
              )}
              {runtime && (
                <div className="prefs-detection" role="status">
                  <PanelIcon name="check" />
                  <div>
                    <strong>
                      Java {runtime.major} · {runtime.version}
                    </strong>
                    <code>{runtime.path}</code>
                  </div>
                </div>
              )}
            </PanelCard>
            <MemoryAllocation
              key={settings.memoryMb}
              memoryMb={settings.memoryMb}
              busy={!!busy}
              onSave={(value) => save({ memoryMb: value }, '已保存游戏内存设置。')}
            />
          </>
        ) : tab === 'advanced' ? (
          <LaunchPreferences key={settings.gameDir} root={settings.gameDir} />
        ) : tab === 'network' ? (
          <NetworkPreferences />
        ) : (
          <>
            <PanelCard icon="palette" title="主题颜色">
              <div className="prefs-row">
                <div className="prefs-row-label">
                  <span>界面强调色</span>
                  <p>应用于导航、选中项和主要操作按钮。</p>
                </div>
                <span className="prefs-color-name">{selectedTheme?.label ?? settings.accent}</span>
              </div>
              <div className="prefs-palette" aria-label="选择主题颜色">
                {themes.map((theme) => (
                  <button
                    key={theme.value}
                    className="prefs-swatch"
                    disabled={!!busy}
                    aria-pressed={selectedTheme?.value === theme.value}
                    onClick={() => save({ accent: theme.value }, '已应用' + theme.label + '主题。')}
                  >
                    <span style={{ backgroundColor: theme.value }}>
                      {selectedTheme?.value === theme.value && <PanelIcon name="check" size={16} />}
                    </span>
                    {theme.label}
                  </button>
                ))}
              </div>
            </PanelCard>
            <AppearancePreferences />
          </>
        )}
        {outcome.text && (
          <p
            className={'prefs-feedback' + (outcome.error ? ' error' : '')}
            role={outcome.error ? 'alert' : 'status'}
          >
            {outcome.text}
          </p>
        )}
      </div>
    </section>
  )
}
