import { useEffect, useRef, useState } from 'react'
import { PanelIcon } from '@renderer/components/common/Panel'

function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('ENOENT')) return '当前游戏目录中尚未生成日志文件夹。'
  return message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
}

export default function GameConsole(): React.JSX.Element {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{
    revision: number
    fileName: string
    text: string
    error?: string
  }>()
  const [directoryError, setDirectoryError] = useState('')
  const viewer = useRef<HTMLPreElement>(null)
  const loading = result?.revision !== revision
  useEffect(() => {
    let active = true
    window.api.gameLog().then(
      (data) => {
        if (active) setResult({ ...data, revision })
      },
      (error) => {
        if (active) setResult({ fileName: '', text: '', revision, error: describe(error) })
      }
    )
    return () => {
      active = false
    }
  }, [revision])
  useEffect(() => {
    if (viewer.current) viewer.current.scrollTop = viewer.current.scrollHeight
  }, [result])
  return (
    <>
      <div className="prefs-log-toolbar">
        <button
          className="prefs-button"
          disabled={loading}
          onClick={() => {
            setDirectoryError('')
            setRevision(revision + 1)
          }}
        >
          <PanelIcon name="refresh" size={14} />
          {loading ? '正在读取…' : '刷新'}
        </button>
        <button
          className="prefs-button"
          onClick={() => {
            setDirectoryError('')
            void window.api.openLogDirectory().catch((e) => setDirectoryError(describe(e)))
          }}
        >
          <PanelIcon name="folder" size={14} />
          打开日志目录
        </button>
      </div>
      {directoryError && (
        <p className="prefs-feedback error" role="alert">
          {directoryError}
        </p>
      )}
      {result?.error ? (
        <p className="prefs-feedback error" role="alert">
          {result.error}
        </p>
      ) : result?.fileName ? (
        <>
          <p className="prefs-log-count">{result.fileName} · 最近 64 KiB</p>
          {result.text ? (
            <pre ref={viewer} className="prefs-log-view" tabIndex={0} aria-label="游戏输出">
              {result.text}
            </pre>
          ) : (
            <p className="prefs-empty">游戏日志已创建，等待游戏写入输出。</p>
          )}
        </>
      ) : (
        <p className="prefs-empty" role="status">
          {loading
            ? '正在读取游戏日志…'
            : '当前游戏目录还没有运行日志。启动游戏后可在这里查看输出。'}
        </p>
      )}
    </>
  )
}
