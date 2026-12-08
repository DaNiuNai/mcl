import { CodeBlockContent, CodeBlock } from '@renderer/components/ui/code-block'
import { FolderOpen, RefreshCw } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import { EmptyDescription } from '@renderer/components/ui/empty'
import { useEffect, useRef, useState } from 'react'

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
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={loading}
          onClick={() => {
            setDirectoryError('')
            setRevision(revision + 1)
          }}
          variant="outline"
        >
          <RefreshCw size={14} aria-hidden="true" />
          {loading ? '正在读取…' : '刷新'}
        </Button>
        <Button
          onClick={() => {
            setDirectoryError('')
            void window.api.openLogDirectory().catch((e) => setDirectoryError(describe(e)))
          }}
          variant="outline"
        >
          <FolderOpen size={14} aria-hidden="true" />
          打开日志目录
        </Button>
      </div>

      {directoryError && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>{directoryError}</AlertDescription>
        </Alert>
      )}

      {result?.error ? (
        <Alert role="alert" variant="destructive">
          <AlertDescription>{result.error}</AlertDescription>
        </Alert>
      ) : result?.fileName ? (
        <>
          <p className="text-xs text-muted-foreground">{result.fileName} · 最近 64 KiB</p>

          {result.text ? (
            <CodeBlock size="sm">
              <CodeBlockContent
                wrap
                ref={viewer}
                tabIndex={0}
                aria-label="游戏输出"
                className="max-h-80"
              >
                {result.text}
              </CodeBlockContent>
            </CodeBlock>
          ) : (
            <EmptyDescription>游戏日志已创建，等待游戏写入输出。</EmptyDescription>
          )}
        </>
      ) : (
        <Alert role="status">
          <AlertDescription>
            {loading
              ? '正在读取游戏日志…'
              : '当前游戏目录还没有运行日志。启动游戏后可在这里查看输出。'}
          </AlertDescription>
        </Alert>
      )}
    </>
  )
}
