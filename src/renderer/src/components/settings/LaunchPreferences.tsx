import { useEffect, useState } from 'react'
import type { LaunchFormData, LaunchOverrides, IsolationPolicy } from '@shared/instances'
import '@renderer/assets/styles/library.css'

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
      <div className="prefs-card" role="status">
        {message || '正在读取启动设置…'}
      </div>
    )
  const effective = { ...form.inherited, ...form.values }
  return (
    <form className="launch-form" onSubmit={(e) => void save(e)}>
      {!id && (
        <label className="lib-instance-picker">
          新实例的默认隔离策略
          <select
            value={form.isolationPolicy}
            onChange={(e) => {
              setDirty(true)
              setForm({ ...form, isolationPolicy: e.target.value as IsolationPolicy })
            }}
          >
            {Object.entries(policies).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      {groups.map((group, index) => (
        <details className="prefs-card launch-group" key={group.title} open={index === 0}>
          <summary>{group.title}</summary>
          {group.fields
            .filter(
              (f) =>
                !(!id && ['isolated', 'javaPath', 'memoryMb'].includes(f.key)) &&
                (!['width', 'height'].includes(f.key) || effective.windowMode === 'custom') &&
                (f.key !== 'authServer' || ['nide', 'authlib'].includes(effective.loginMode || ''))
            )
            .map((f) => {
              const inherited = id !== '' && form.values[f.key] === undefined
              const value = effective[f.key] ?? f.fallback ?? ''
              const fieldId = 'launch-setting-' + f.key
              return (
                <div className="launch-field" key={f.key}>
                  <div className="launch-field-head">
                    <label htmlFor={fieldId}>{f.label}</label>
                    {id && (
                      <label className="lib-inherit">
                        <input
                          type="checkbox"
                          checked={!inherited}
                          onChange={(e) =>
                            edit(
                              f.key,
                              e.target.checked
                                ? f.number
                                  ? Number(value) || f.number[0]
                                  : value
                                : undefined
                            )
                          }
                        />
                        单独设置
                      </label>
                    )}
                  </div>
                  {f.key === 'javaPath' ? (
                    <div className="lib-tools">
                      <code>{value || '自动检测'}</code>
                      <button
                        className="prefs-button"
                        type="button"
                        disabled={inherited || busy}
                        onClick={async () => {
                          try {
                            const path = await window.api.pickJava()
                            if (path) edit(f.key, path)
                          } catch (e) {
                            setMessage((e as Error).message)
                          }
                        }}
                      >
                        浏览
                      </button>
                      <button
                        className="prefs-link"
                        type="button"
                        disabled={inherited || busy}
                        onClick={() => edit(f.key, '')}
                      >
                        自动检测
                      </button>
                    </div>
                  ) : f.choices ? (
                    <select
                      id={fieldId}
                      value={String(value)}
                      disabled={inherited || busy}
                      onChange={(e) => edit(f.key, e.target.value)}
                    >
                      {f.choices.map(([k, v]) => (
                        <option value={k} key={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  ) : f.boolean ? (
                    <input
                      id={fieldId}
                      type="checkbox"
                      disabled={inherited || busy}
                      checked={Boolean(value)}
                      onChange={(e) => edit(f.key, e.target.checked)}
                    />
                  ) : (
                    <input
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
                  {f.hint && <small>{f.hint}</small>}
                </div>
              )
            })}
        </details>
      ))}
      <div className="lib-section-head">
        <button className="prefs-button lib-primary" type="submit" disabled={busy || !dirty}>
          {busy ? '保存中…' : '保存启动设置'}
        </button>
        {id && (
          <button
            className="prefs-link"
            type="button"
            disabled={busy}
            onClick={() => {
              setForm({ ...form, values: {} })
              setDirty(true)
            }}
          >
            全部跟随全局
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="prefs-feedback">
          {message}
        </p>
      )}
    </form>
  )
}
