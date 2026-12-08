import { minecraftAssetsUrl } from '@shared/desktop'
import { CodeBlockContent, CodeBlock } from '@renderer/components/ui/code-block'
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent
} from '@renderer/components/ui/accordion'
import {
  Cpu,
  FolderOpen,
  BookOpen,
  Calculator,
  Terminal,
  Heart,
  Info,
  RefreshCw,
  Copy,
  ExternalLink,
  Search
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renderer/components/ui/input-group'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { EmptyDescription } from '@renderer/components/ui/empty'
import { Badge } from '@renderer/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import Toolbox from './Toolbox'
import Updater from './Updater'
import Diagnostics from './Diagnostics'
import type { HelpArticle } from '@shared/desktop'
import { useEffect, useState } from 'react'
import GameConsole from './GameConsole'
import { PanelCard } from '@renderer/components/common/Panel'

interface MoreProps {
  initialDiagnostic?: boolean
  gameDir: string
  logs: string[]
  onRefresh: () => Promise<void>
  onOpenDirectory: () => Promise<void>
  onOpenExternal: (url: string) => Promise<void>
}

const helpArticles = [
  {
    title: '第一次使用时怎样安装游戏？',
    category: '安装与启动',
    text: '进入「下载」，从 Minecraft 版本列表中选择一个正式版并安装。安装完成后回到启动页，选择刚安装的版本，填写玩家名称并启动游戏。'
  },
  {
    title: '如何使用已有的 Minecraft 游戏目录？',
    category: '版本管理',
    text: '在「设置 → 启动设置」中更改游戏目录，选择包含 versions、libraries 和 assets 的文件夹。回到版本列表后，选择其中的本地版本。'
  },
  {
    title: '启动时提示找不到 Java，该选择哪个文件？',
    category: 'Java 与内存',
    text: '在「设置 → 启动设置」中点击「检测 Java」。若未检测到，可直接点击「安装 Java」下载匹配的运行时，或手动选择已有 Java 安装目录中 bin 下的 java 可执行文件。Windows 可选择 java.exe。'
  },
  {
    title: '为什么切换版本后看不到以前的存档？',
    category: '版本管理',
    text: '查看「设置 → 启动设置」中的版本隔离。启用时，存档位于游戏目录的 versions/版本名/saves。关闭时，存档位于游戏目录的 saves。切换隔离模式后，游戏将从对应目录读取存档。导入的整合包默认使用独立目录。'
  },
  {
    title: '游戏内存不足或启动后闪退怎么办？',
    category: '故障排查',
    text: '先在「运行日志」中查看最后的错误信息。出现堆内存不足时，可在「设置 → 启动设置」中适当提高最大游戏内存并点击「应用」。若系统可用内存不足，关闭占用内存较高的应用后重试。'
  },
  {
    title: '在哪里查看 Minecraft 的详细日志？',
    category: '故障排查',
    text: '进入「更多 → 运行日志 → 游戏输出」，可查看当前实例最近的日志，或打开日志目录阅读完整文件。游戏生成的崩溃报告位于同一运行目录的 crash-reports 文件夹。'
  },
  {
    title: '怎样给一个实例导入或停用模组？',
    category: '安装与启动',
    text: '打开实例管理，在「模组管理」中选择目标实例并导入 JAR 文件。点击文件旁的开关可以停用和重新启用模组。请确保实例已安装相应加载器，且模组与游戏版本匹配。'
  },
  {
    title: '如何加入好友在局域网开放的世界？',
    category: '多人联机',
    text: '请好友在 Minecraft Java 版的暂停菜单中向局域网开放世界。连接同一网络后，在联机页面选择与好友相符的游戏版本，点击「搜索世界」，再点击发现的世界旁的「加入」。如果已知 IP 和端口，也可填写地址后直接加入。'
  }
]

const tabs = [
  { id: 'help', title: '帮助中心' },
  { id: 'tools', title: '百宝箱' },
  { id: 'logs', title: '运行日志' },
  { id: 'about', title: '关于与鸣谢' }
] as const
type MoreTab = (typeof tabs)[number]['id']

function HelpCenter(): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [extra, setExtra] = useState<HelpArticle[]>([]),
    [category, setCategory] = useState(''),
    [msg, setMsg] = useState(''),
    [rev, setRev] = useState(0)
  useEffect(() => {
    window.api
      .helpArticles()
      .then(setExtra)
      .catch((e) => setMsg(String(e)))
  }, [rev])
  const all = [...helpArticles, ...extra]
  const needle = query.trim().toLowerCase()
  const articles = all.filter(
    (article) =>
      (!category || category === article.category) &&
      (article.title + article.category + article.text).toLowerCase().includes(needle)
  )

  return (
    <PanelCard icon={BookOpen} title="常见问题">
      <InputGroup className="min-w-40 flex-1">
        <InputGroupAddon>
          <Search size={16} aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          value={query}
          placeholder="搜索版本、Java、存档…"
          aria-label="搜索帮助文章"
          onChange={(event) => setQuery(event.target.value)}
        />
      </InputGroup>
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label="帮助分类"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="max-w-full"
        >
          <NativeSelectOption value="">全部分类</NativeSelectOption>
          {[...new Set(all.map((a) => a.category))].map((c) => (
            <NativeSelectOption key={c}>{c}</NativeSelectOption>
          ))}
        </NativeSelect>
        <Button
          onClick={() => void window.api.openHelp().catch((e) => setMsg(String(e)))}
          variant="outline"
        >
          打开自定义帮助目录
        </Button>
        <Button onClick={() => setRev(rev + 1)} variant="outline">
          重新加载
        </Button>
      </div>
      <small className="text-xs text-muted-foreground">
        可在帮助目录添加 Markdown 文章，或含 title、category、text 字段的 JSON 文件。
      </small>
      {msg && <p className="text-sm leading-relaxed">{msg}</p>}
      {articles.length ? (
        <Accordion>
          {articles.map((article, index) => (
            <AccordionItem value={article.title + ':' + index} key={article.title + ':' + index}>
              <AccordionTrigger>
                <span className="flex flex-1 items-center gap-2 text-left">
                  {article.title}
                  <Badge variant="secondary">{article.category}</Badge>
                </span>
              </AccordionTrigger>
              <AccordionContent className="whitespace-pre-line">{article.text}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      ) : (
        <EmptyDescription>没有找到相关问题。试试“版本”、“内存”或“日志”。</EmptyDescription>
      )}
    </PanelCard>
  )
}

function DimensionCalculator(): React.JSX.Element {
  const [fromOverworld, setFromOverworld] = useState(true)
  const [x, setX] = useState('')
  const [z, setZ] = useState('')
  const inputsValid = [x, z].every(
    (coordinate) => coordinate.trim() !== '' && Number.isFinite(Number(coordinate))
  )
  const scale = fromOverworld ? 1 / 8 : 8
  return (
    <PanelCard icon={Calculator} title="传送门坐标换算">
      <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
        <Field>
          <FieldLabel htmlFor="more-from-overworld">换算方向</FieldLabel>
          <NativeSelect
            value={fromOverworld ? 'overworld' : 'nether'}
            onChange={(event) => setFromOverworld(event.target.value === 'overworld')}
            id="more-from-overworld"
            className="max-w-full"
          >
            <NativeSelectOption value="overworld">主世界 → 下界</NativeSelectOption>
            <NativeSelectOption value="nether">下界 → 主世界</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="more-x">X 坐标</FieldLabel>
          <Input
            type="number"
            step="any"
            value={x}
            onChange={(event) => setX(event.target.value)}
            placeholder="0"
            id="more-x"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="more-z">Z 坐标</FieldLabel>
          <Input
            type="number"
            step="any"
            value={z}
            onChange={(event) => setZ(event.target.value)}
            placeholder="0"
            id="more-z"
          />
        </Field>
      </div>
      <div
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-3"
      >
        <span>{fromOverworld ? '下界' : '主世界'}方块坐标</span>
        <output>
          {inputsValid
            ? 'X ' + Math.floor(Number(x) * scale) + '　 Z ' + Math.floor(Number(z) * scale)
            : '输入 X 和 Z 后计算'}
        </output>
      </div>
    </PanelCard>
  )
}

function EnvironmentInfo(): React.JSX.Element {
  const agent = navigator.userAgent
  const electron = agent.match(/Electron\/([\w.]+)/)?.[1]
  const chrome = agent.match(/Chrome\/([\w.]+)/)?.[1]
  const os = agent.includes('Windows NT')
    ? 'Windows'
    : agent.includes('Mac OS X')
      ? 'macOS'
      : agent.includes('Linux')
        ? 'Linux'
        : navigator.platform
  return (
    <dl className="grid gap-2 [&>div]:flex [&>div]:items-center [&>div]:justify-between [&_dt]:text-muted-foreground">
      <div>
        <dt>操作系统</dt>
        <dd>{os}</dd>
      </div>
      {electron && (
        <div>
          <dt>Electron</dt>
          <dd>{electron}</dd>
        </div>
      )}
      {chrome && (
        <div>
          <dt>Chromium</dt>
          <dd>{chrome}</dd>
        </div>
      )}
    </dl>
  )
}

export default function More({
  gameDir,
  initialDiagnostic,
  logs,
  onRefresh,
  onOpenDirectory,
  onOpenExternal
}: MoreProps): React.JSX.Element {
  const [tab, setTab] = useState<MoreTab>(initialDiagnostic ? 'logs' : 'help')
  const [logView, setLogView] = useState<'launcher' | 'game'>('launcher')
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState({ text: '', error: false })
  const needle = filter.trim().toLowerCase()
  const visibleLogs = logs.filter((line) => line.toLowerCase().includes(needle))

  async function run(task: () => Promise<void>, message = ''): Promise<void> {
    setBusy(true)
    setOutcome({ text: '', error: false })
    try {
      await task()
      if (message) setOutcome({ text: message, error: false })
    } catch (error) {
      setOutcome({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally {
      setBusy(false)
    }
  }

  function switchTab(next: MoreTab): void {
    setTab(next)
    setOutcome({ text: '', error: false })
    if (next === 'logs') void run(onRefresh)
  }

  function open(url: string): void {
    void run(() => onOpenExternal(url))
  }

  return (
    <Tabs
      value={tab}
      onValueChange={(next) => switchTab(next as typeof tab)}
      className="min-w-0 gap-5"
      aria-label="更多"
    >
      <TabsList aria-label="更多功能分类" className="max-w-full">
        {tabs.map((item) => (
          <TabsTrigger key={item.id} value={item.id}>
            {item.title}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={tab} className="flex min-w-0 flex-col gap-4">
        {tab === 'help' && <HelpCenter />}
        {tab === 'tools' && (
          <>
            <DimensionCalculator />

            <Toolbox />

            <PanelCard icon={FolderOpen} title="游戏文件">
              <div className="flex flex-wrap items-center gap-2 [&>code]:min-w-0 [&>code]:flex-1 [&>code]:break-all">
                <code title={gameDir} className="break-all font-mono text-xs">
                  {gameDir || '尚未选择游戏目录'}
                </code>
                <Button
                  disabled={busy || !gameDir}
                  onClick={() => void run(onOpenDirectory)}
                  variant="outline"
                >
                  打开目录
                </Button>
              </div>
            </PanelCard>

            <PanelCard icon={Cpu} title="运行环境">
              <EnvironmentInfo />
            </PanelCard>
          </>
        )}
        {tab === 'logs' && <Diagnostics />}
        {tab === 'logs' && (
          <PanelCard icon={Terminal} title="运行日志">
            <Tabs
              value={logView}
              onValueChange={(next) => {
                setLogView(next as typeof logView)
                setOutcome({ text: '', error: false })
              }}
            >
              <TabsList aria-label="日志来源" className="max-w-full">
                {(
                  [
                    ['launcher', '启动器记录'],
                    ['game', '游戏输出']
                  ] as const
                ).map(([value, title]) => (
                  <TabsTrigger key={value} value={value}>
                    {title}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value={logView} className="grid gap-3">
                {logView === 'game' ? (
                  <GameConsole />
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <InputGroup className="min-w-40 flex-1">
                        <InputGroupAddon>
                          <Search size={16} aria-hidden="true" />
                        </InputGroupAddon>
                        <InputGroupInput
                          type="search"
                          value={filter}
                          placeholder="筛选日志内容"
                          aria-label="筛选日志内容"
                          onChange={(event) => setFilter(event.target.value)}
                        />
                      </InputGroup>
                      <Button
                        disabled={busy}
                        onClick={() => void run(onRefresh, '日志已刷新。')}
                        variant="outline"
                      >
                        <RefreshCw size={14} aria-hidden="true" />
                        刷新
                      </Button>
                      <Button
                        disabled={busy || !visibleLogs.length}
                        onClick={() =>
                          void run(
                            () => navigator.clipboard.writeText(visibleLogs.join('\n')),
                            '当前日志已复制。'
                          )
                        }
                        variant="outline"
                      >
                        <Copy size={14} aria-hidden="true" />
                        复制
                      </Button>
                    </div>

                    {visibleLogs.length ? (
                      <>
                        <CodeBlock size="sm">
                          <CodeBlockContent
                            wrap
                            tabIndex={0}
                            aria-label="日志内容"
                            className="max-h-80"
                          >
                            {visibleLogs.join('\n')}
                          </CodeBlockContent>
                        </CodeBlock>

                        <p className="text-xs text-muted-foreground">
                          显示 {visibleLogs.length} 条记录
                        </p>
                      </>
                    ) : (
                      <EmptyDescription>
                        {busy
                          ? '正在读取日志…'
                          : logs.length
                            ? '没有匹配的日志。'
                            : '暂无运行记录。'}
                      </EmptyDescription>
                    )}
                  </>
                )}
              </TabsContent>
            </Tabs>
          </PanelCard>
        )}
        {tab === 'about' && (
          <>
            <PanelCard icon={Heart} title="原作与鸣谢">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="grid min-w-0 flex-1 gap-1">
                  <strong>龙腾猫跃</strong>
                  <p className="text-sm leading-relaxed">
                    Plain Craft Launcher 原作者。感谢原项目及社区贡献者。
                  </p>
                </div>
                <Button
                  disabled={busy}
                  onClick={() => open('https://meloong.com/afd/a/LTCat')}
                  variant="outline"
                >
                  赞助原作者
                  <ExternalLink size={14} aria-hidden="true" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <div className="grid min-w-0 flex-1 gap-1">
                  <strong>Minecraft: Java Edition 26.3</strong>
                  <p className="text-sm text-muted-foreground">
                    方块模型、界面贴图与音效来自 Mojang Studios，由 minecraft-assets 项目整理。
                  </p>
                </div>
                <Button disabled={busy} variant="outline" onClick={() => open(minecraftAssetsUrl)}>
                  素材来源 <ExternalLink data-icon="inline-end" />
                </Button>
              </div>
            </PanelCard>

            <PanelCard icon={Info} title="PCL 方境重构版">
              <p className="text-sm leading-relaxed">
                本启动器由第三方参考 Plain Craft Launcher 2 独立重写，使用 Electron、TypeScript 和
                React 构建。
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  disabled={busy}
                  onClick={() => open('https://github.com/Meloong-Git/PCL')}
                  variant="ghost"
                >
                  访问 PCL 原项目
                  <ExternalLink size={14} aria-hidden="true" />
                </Button>
                <Button
                  disabled={busy}
                  onClick={() =>
                    open(
                      'https://www.minecraft.net/zh-hans/store/minecraft-java-bedrock-edition-pc'
                    )
                  }
                  variant="ghost"
                >
                  购买正版 Minecraft
                  <ExternalLink size={14} aria-hidden="true" />
                </Button>
              </div>
            </PanelCard>

            <Updater />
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
