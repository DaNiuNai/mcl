import { ChevronDown } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel, FieldDescription } from '@renderer/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@renderer/components/ui/native-select'
import { Input } from '@renderer/components/ui/input'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Card, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent
} from '@renderer/components/ui/collapsible'
import { useEffect, useState } from 'react'
import type { LaunchFormData, LaunchOverrides, IsolationPolicy } from '@shared/instances'

const policies: Record<IsolationPolicy, string> = {
  global: '使用全局隔离开关',
  none: '共享目录',
  modded: '隔离可安装模组的版本',
  preview: '隔离非正式版',
  'modded-preview': '隔离可安装模组的版本和非正式版',
  all: '隔离所有版本'
}
type Key = keyof LaunchOverrides
type Choice = [string, string]
interface Field {
  key: Key
  label: string
  choices?: Choice[]
  number?: [number, number]
  fallback?: string | number | boolean
  boolean?: boolean
  hint?: string
}
const groups: { title: string; fields: Field[] }[] = [
  {
    title: '游戏运行环境',
    fields: [
      {
        key: 'isolated',
        label: '此实例使用独立目录',
        boolean: true,
        fallback: true,
        hint: '切换后将从对应目录读取存档和模组。'
      },
      {
        key: 'javaMajor',
        label: '优先选择的 Java 主版本',
        number: [1, 100],
        hint: '留空时读取游戏版本要求。'
      },
      {
        key: 'javaPath',
        label: 'Java 可执行文件',
        hint: '使用文件选择器指定 Java，留空时自动检测。'
      },
      {
        key: 'memoryMode',
        label: '内存分配方式',
        choices: [
          ['fixed', '指定上限'],
          ['auto', '根据可用内存自动分配']
        ],
        fallback: 'fixed'
      },
      { key: 'memoryMb', label: '最大内存（MB）', number: [512, 16384], fallback: 2048 },
      {
        key: 'gc',
        label: '垃圾收集器',
        choices: [
          ['default', 'Java 默认'],
          ['g1', 'G1'],
          ['zgc', 'ZGC（Java 15 及以上）']
        ],
        fallback: 'default'
      }
    ]
  },
  {
    title: '窗口和进程',
    fields: [
      {
        key: 'windowMode',
        label: '游戏窗口',
        choices: [
          ['default', '游戏默认'],
          ['custom', '自定义尺寸'],
          ['launcher', '与启动器尺寸一致'],
          ['fullscreen', '全屏']
        ],
        fallback: 'default'
      },
      { key: 'width', label: '窗口宽度（像素）', number: [320, 16384], fallback: 854 },
      { key: 'height', label: '窗口高度（像素）', number: [200, 16384], fallback: 480 },
      {
        key: 'behavior',
        label: '游戏进程启动后',
        choices: [
          ['keep', '保留启动器窗口'],
          ['hide', '隐藏窗口，游戏退出后恢复'],
          ['minimize', '最小化启动器'],
          ['quit', '退出启动器']
        ],
        fallback: 'keep'
      },
      {
        key: 'priority',
        label: '进程优先级',
        choices: [
          ['normal', '正常'],
          ['low', '较低'],
          ['high', '较高']
        ],
        fallback: 'normal'
      }
    ]
  },
  {
    title: '账户和服务器',
    fields: [
      {
        key: 'loginMode',
        label: '登录方式',
        choices: [
          ['any', '使用当前账户'],
          ['microsoft', '仅微软正版账户'],
          ['offline', '仅离线账户'],
          ['nide', '统一通行证'],
          ['authlib', '第三方认证服务器']
        ],
        fallback: 'any'
      },
      {
        key: 'authServer',
        label: '认证服务器或统一通行证 ID',
        hint: '第三方认证请填写 HTTPS API 地址。'
      },
      {
        key: 'server',
        label: '启动后进入服务器',
        hint: '例如 play.example.com:25565，留空进入游戏主菜单。'
      }
    ]
  },
  {
    title: '高级启动参数',
    fields: [
      { key: 'jvmArgs', label: '附加 JVM 参数', hint: '用空格分隔参数，带空格的参数使用引号。' },
      { key: 'gameArgs', label: '附加游戏参数' },
      {
        key: 'beforeCommand',
        label: '启动前执行命令',
        hint: '以游戏运行目录为工作目录。可使用 MCL_GAME_DIR、MCL_ROOT 和 MCL_VERSION 环境变量。'
      },
      { key: 'waitCommand', label: '等待命令成功退出后启动游戏', boolean: true, fallback: true }
    ]
  }
]

export default function LaunchPreferences({
  root,
  id = ''
}: {
  root: string
  id?: string
}): React.JSX.Element {
  const [form, setForm] = useState<LaunchFormData | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [dirty, setDirty] = useState(false)
  useEffect(() => {
    let current = true
    window.api.getLaunchSettings(root, id).then(
      (value) => {
        if (current) setForm(value)
      },
      (error) => {
        if (current) setMessage(error.message)
      }
    )
    return () => {
      current = false
    }
  }, [root, id])
  function edit(key: Key, value: unknown): void {
    setDirty(true)
    setForm((old) => {
      if (!old) return old
      const values = { ...old.values, [key]: value }
      if (value === undefined) delete values[key]
      return { ...old, values }
    })
  }
  async function save(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (!form) return
    setBusy(true)
    try {
      await window.api.saveLaunchSettings(root, id, form.values, form.isolationPolicy)
      setDirty(false)
      setMessage('启动设置已保存。')
    } catch (error) {
      setMessage((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!form)
    return (
      <Card role="status">
        <CardContent className="flex min-w-0 flex-col gap-4">
          {message || '正在读取启动设置…'}
        </CardContent>
      </Card>
    )
  const effective = { ...form.inherited, ...form.values }
  return (
    <form onSubmit={(e) => void save(e)} className="grid gap-4">
      {!id && (
        <Field>
          <FieldLabel htmlFor="launch-preferences-form-isolation-policy">
            新实例的默认隔离策略
          </FieldLabel>
          <NativeSelect
            value={form.isolationPolicy}
            onChange={(e) => {
              setDirty(true)
              setForm({ ...form, isolationPolicy: e.target.value as IsolationPolicy })
            }}
            id="launch-preferences-form-isolation-policy"
            className="max-w-full"
          >
            {Object.entries(policies).map(([k, v]) => (
              <NativeSelectOption key={k} value={k}>
                {v}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      )}
      {groups.map((group, index) => (
        <Collapsible
          key={group.title}
          defaultOpen={index === 0}
          className="min-w-0 rounded-lg border bg-card p-3"
        >
          <CollapsibleTrigger
            render={<Button variant="ghost" className="w-full justify-between" />}
          >
            {group.title}
            <ChevronDown data-icon="inline-end" />
          </CollapsibleTrigger>
          <CollapsibleContent className="grid gap-3 pt-3" keepMounted>
            {group.fields
              .filter(
                (f) =>
                  !(!id && ['isolated', 'javaPath', 'memoryMb'].includes(f.key)) &&
                  (!['width', 'height'].includes(f.key) || effective.windowMode === 'custom') &&
                  (f.key !== 'authServer' ||
                    ['nide', 'authlib'].includes(effective.loginMode || ''))
              )
              .map((f) => {
                const inherited = id !== '' && form.values[f.key] === undefined
                const value = effective[f.key] ?? f.fallback ?? ''
                const fieldId = 'launch-setting-' + f.key
                return (
                  <Field key={f.key}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <FieldLabel htmlFor={fieldId}>{f.label}</FieldLabel>
                      {id && (
                        <FieldLabel className="w-fit font-normal">
                          <Checkbox
                            checked={!inherited}
                            onCheckedChange={(checked) =>
                              edit(
                                f.key,
                                checked
                                  ? f.number
                                    ? Number(value) || f.number[0]
                                    : value
                                  : undefined
                              )
                            }
                          />
                          单独设置
                        </FieldLabel>
                      )}
                    </div>
                    {f.key === 'javaPath' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="break-all font-mono text-xs">{value || '自动检测'}</code>
                        <Button
                          type="button"
                          disabled={inherited || busy}
                          id={fieldId}
                          onClick={async () => {
                            try {
                              const path = await window.api.pickJava()
                              if (path) edit(f.key, path)
                            } catch (e) {
                              setMessage((e as Error).message)
                            }
                          }}
                          variant="outline"
                        >
                          浏览
                        </Button>
                        <Button
                          type="button"
                          disabled={inherited || busy}
                          onClick={() => edit(f.key, '')}
                          variant="ghost"
                        >
                          自动检测
                        </Button>
                      </div>
                    ) : f.choices ? (
                      <NativeSelect
                        id={fieldId}
                        value={String(value)}
                        disabled={inherited || busy}
                        onChange={(e) => edit(f.key, e.target.value)}
                        className="max-w-full"
                      >
                        {f.choices.map(([k, v]) => (
                          <NativeSelectOption value={k} key={k}>
                            {v}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    ) : f.boolean ? (
                      <div>
                        <Checkbox
                          id={fieldId}
                          disabled={inherited || busy}
                          checked={Boolean(value)}
                          onCheckedChange={(checked) => edit(f.key, checked)}
                        />
                      </div>
                    ) : (
                      <Input
                        id={fieldId}
                        type={f.number ? 'number' : 'text'}
                        min={f.number?.[0]}
                        max={f.number?.[1]}
                        disabled={inherited || busy}
                        value={String(value)}
                        onChange={(e) =>
                          edit(
                            f.key,
                            f.number
                              ? e.target.value
                                ? Number(e.target.value)
                                : undefined
                              : e.target.value
                          )
                        }
                      />
                    )}
                    {f.hint && <FieldDescription>{f.hint}</FieldDescription>}
                  </Field>
                )
              })}
          </CollapsibleContent>
        </Collapsible>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="submit" disabled={busy || !dirty}>
          {busy ? '保存中…' : '保存启动设置'}
        </Button>
        {id && (
          <Button
            type="button"
            disabled={busy}
            onClick={() => {
              setForm({ ...form, values: {} })
              setDirty(true)
            }}
            variant="ghost"
          >
            全部跟随全局
          </Button>
        )}
      </div>
      {message && (
        <Alert role="status">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </form>
  )
}
