import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Cpu, FolderOpen, Coffee, Palette, Info, Check, Moon, Sun } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Switch } from '@renderer/components/ui/switch'
import { Slider } from '@renderer/components/ui/slider'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { Badge } from '@renderer/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { useId, useState } from 'react'
import { defaultAccent, type Settings, type JavaInfo } from '@shared/launcher'
import { PanelCard } from '@renderer/components/common/Panel'
import LaunchPreferences from './LaunchPreferences'
import NetworkPreferences from './NetworkPreferences'
import AppearancePreferences from './AppearancePreferences'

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
    <PanelCard icon={Cpu} title="内存分配">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid min-w-0 flex-1 gap-1">
          <span id={id}>最大游戏内存</span>
          <p className="text-sm leading-relaxed">
            限制 Java 堆内存的上限。更高的分配量会占用更多系统内存。
          </p>
        </div>
        <output className="font-medium tabular-nums">
          {(draft / 1024).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}{' '}
          <small className="text-xs text-muted-foreground">GB</small>
        </output>
      </div>
      <div className="flex items-center gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-2 [&>div:last-child]:flex [&>div:last-child]:justify-between [&>div:last-child]:text-xs [&>div:last-child]:text-muted-foreground">
          <Slider
            aria-labelledby={id}
            min={512}
            max={16384}
            step={256}
            disabled={busy}
            value={[draft]}
            onValueChange={(value) => setDraft(Array.isArray(value) ? value[0] : value)}
          />
          <div>
            <span>512 MB</span>
            <span>16 GB</span>
          </div>
        </div>
        <Button
          disabled={busy || draft === memoryMb}
          onClick={() => onSave(draft)}
          variant="outline"
        >
          应用
        </Button>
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
  const themes = [
    { value: defaultAccent, label: '草地绿' },
    ...blueThemes,
    ...(navigator.platform.startsWith('Win') ? [] : otherThemes)
  ]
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
    <Tabs
      value={tab}
      onValueChange={(next) => {
        setTab(next as typeof tab)
        setOutcome({ text: '', error: false })
      }}
      className="min-w-0 gap-5"
      aria-label="设置"
    >
      <TabsList aria-label="设置分类" className="max-w-full">
        {(
          [
            { id: 'launch', label: '启动设置' },
            { id: 'advanced', label: '启动选项' },
            { id: 'network', label: '下载与网络' },
            { id: 'appearance', label: '个性化' }
          ] as const
        ).map((item) => (
          <TabsTrigger key={item.id} value={item.id}>
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={tab} className="flex min-w-0 flex-col gap-4">
        {tab === 'launch' ? (
          <>
            <PanelCard icon={FolderOpen} title="游戏目录">
              <div className="flex flex-wrap items-center gap-2 [&>code]:min-w-0 [&>code]:flex-1 [&>code]:break-all">
                <code title={settings.gameDir} className="break-all font-mono text-xs">
                  {settings.gameDir || '尚未选择游戏目录'}
                </code>
                <Button disabled={!!busy} onClick={() => choose('gameDir')} variant="outline">
                  更改目录
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <div className="grid min-w-0 flex-1 gap-1">
                  <span id="prefs-isolate">版本隔离</span>
                  <p id="prefs-isolate-note" className="text-sm leading-relaxed">
                    每个版本使用独立的存档、模组和游戏设置。
                  </p>
                </div>
                <Switch
                  checked={settings.isolated}
                  aria-labelledby="prefs-isolate"
                  aria-describedby="prefs-isolate-note"
                  disabled={!!busy}
                  onCheckedChange={(isolated) =>
                    save({ isolated }, isolated ? '已开启版本隔离。' : '已关闭版本隔离。')
                  }
                />
              </div>
            </PanelCard>

            <PanelCard icon={Coffee} title="Java 运行环境">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="grid min-w-0 flex-1 gap-1">
                  <span>{settings.javaPath ? '指定 Java' : '自动选择 Java'}</span>
                  <p className="text-sm leading-relaxed">
                    {settings.javaPath
                      ? '启动时使用所选的可执行文件。'
                      : '启动时检测本机可用的 Java 运行环境。'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button disabled={!!busy} onClick={detectJava} variant="outline">
                    {busy === 'detect' ? '检测中…' : '检测 Java'}
                  </Button>
                  <Button disabled={!!busy} onClick={() => choose('javaPath')} variant="outline">
                    手动选择
                  </Button>
                </div>
              </div>
              {settings.javaPath && (
                <div className="flex flex-wrap items-center gap-2 border-t pt-4 [&>code]:min-w-0 [&>code]:flex-1 [&>code]:break-all">
                  <code className="break-all font-mono text-xs">{settings.javaPath}</code>
                  <Button
                    disabled={!!busy}
                    onClick={() => {
                      setDetected(undefined)
                      save({ javaPath: '' }, '已恢复自动选择 Java。')
                    }}
                    variant="ghost"
                  >
                    恢复自动选择
                  </Button>
                </div>
              )}
              {requiredJava && onInstallJava && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                  <div className="grid min-w-0 flex-1 gap-1">
                    <span>匹配游戏的 Java</span>
                    <p className="text-sm leading-relaxed">
                      推荐使用 Java {requiredJava}。安装完成后会自动选用该运行时。
                    </p>
                  </div>
                  <Button
                    disabled={!!busy}
                    onClick={() =>
                      void run('install-java', async () => {
                        await onInstallJava(requiredJava)
                        return undefined
                      })
                    }
                    variant="outline"
                  >
                    {busy === 'install-java' ? '正在安装…' : '安装 Java ' + requiredJava}
                  </Button>
                </div>
              )}
              {runtime === null && (
                <div role="status" className="flex items-center gap-2 text-sm">
                  <Info aria-hidden="true" />
                  <span>
                    未检测到可用的 Java。
                    {onInstallJava && requiredJava
                      ? '可安装推荐版本，也可手动选择现有 Java。'
                      : '请安装匹配的运行时，或手动选择现有 Java。'}
                  </span>
                </div>
              )}
              {runtime && (
                <div role="status" className="flex items-center gap-2 text-sm">
                  <Check aria-hidden="true" />
                  <div>
                    <strong>
                      Java {runtime.major} · {runtime.version}
                    </strong>
                    <code className="break-all font-mono text-xs">{runtime.path}</code>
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
            <PanelCard icon={Palette} title="界面主题">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span id="display-mode-label">显示模式</span>
                <ToggleGroup
                  variant="outline"
                  value={[settings.colorMode]}
                  disabled={!!busy}
                  aria-labelledby="display-mode-label"
                  onValueChange={([colorMode]) => {
                    if (colorMode === 'light' || colorMode === 'dark') {
                      save({ colorMode }, '已保存显示模式。')
                    }
                  }}
                >
                  <ToggleGroupItem value="light">
                    <Sun />
                    浅色
                  </ToggleGroupItem>
                  <ToggleGroupItem value="dark">
                    <Moon />
                    深色
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
              <div className="flex items-center justify-between gap-3 border-t pt-4">
                <span id="interface-sounds-label">界面交互音效</span>
                <Switch
                  aria-labelledby="interface-sounds-label"
                  data-interface-sound="silent"
                  checked={settings.interfaceSounds}
                  disabled={!!busy}
                  onCheckedChange={(interfaceSounds) =>
                    save(
                      { interfaceSounds },
                      interfaceSounds ? '已开启界面音效。' : '已关闭界面音效。'
                    )
                  }
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <div className="grid min-w-0 flex-1 gap-1">
                  <span>界面强调色</span>
                  <p className="text-sm leading-relaxed">应用于导航、选中项和主要操作按钮。</p>
                </div>
                <Badge variant="secondary">{selectedTheme?.label ?? settings.accent}</Badge>
              </div>
              <ToggleGroup
                variant="outline"
                spacing={2}
                value={[settings.accent]}
                disabled={!!busy}
                aria-label="选择主题颜色"
                className="flex-wrap"
                onValueChange={([accent]) => {
                  const theme = themes.find((item) => item.value === accent)
                  if (theme) void save({ accent }, '已应用' + theme.label + '主题。')
                }}
              >
                {themes.map((theme) => (
                  <ToggleGroupItem key={theme.value} value={theme.value}>
                    <span
                      className="grid size-4 place-items-center border border-current/30"
                      style={{ backgroundColor: theme.value }}
                    >
                      {selectedTheme?.value === theme.value && <Check aria-hidden="true" />}
                    </span>
                    {theme.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </PanelCard>

            <AppearancePreferences />
          </>
        )}
        {outcome.text && (
          <Alert
            role={outcome.error ? 'alert' : 'status'}
            variant={outcome.error ? 'destructive' : 'default'}
          >
            <AlertDescription>{outcome.text}</AlertDescription>
          </Alert>
        )}
      </TabsContent>
    </Tabs>
  )
}
