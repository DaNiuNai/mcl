import { CodeBlockContent, CodeBlock } from '@renderer/components/ui/code-block'
import { ChevronDown } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@renderer/components/ui/card'
import { Alert, AlertDescription } from '@renderer/components/ui/alert'
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent
} from '@renderer/components/ui/collapsible'
import { useEffect, useState } from 'react'
import type { Report } from '@shared/desktop'
export default function Diagnostics(): React.JSX.Element {
  const [report, setReport] = useState<Report | null>(null),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('')
  useEffect(() => {
    let live = true
    window.api
      .diagnose('last')
      .then((r) => {
        if (live) setReport(r)
      })
      .catch((e) => setMsg(String(e)))
    return () => {
      live = false
    }
  }, [])
  async function run(kind: 'current' | 'import' | 'export'): Promise<void> {
    setBusy(true)
    setMsg('')
    try {
      const data = await window.api.diagnose(kind)
      if (data) setReport(data)
    } catch (e) {
      setMsg(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>崩溃诊断</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={busy} onClick={() => void run('current')} variant="outline">
            分析当前实例
          </Button>
          <Button disabled={busy} onClick={() => void run('import')} variant="outline">
            导入日志或报告包
          </Button>
          <Button
            disabled={busy || !report?.files.length}
            onClick={() => void run('export')}
            variant="outline"
          >
            导出诊断包
          </Button>
        </div>
        {msg && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{msg}</AlertDescription>
          </Alert>
        )}
        {report?.files.length ? (
          <>
            <small className="text-xs text-muted-foreground">
              已收集 {report.files.length} 份日志
            </small>

            {!report.findings.length && (
              <p className="text-sm leading-relaxed">
                未匹配到已知原因，可展开日志查看异常上下文。
              </p>
            )}

            {report.findings.map((f) => (
              <article key={f.title}>
                <h3 className="text-sm font-semibold">{f.title}</h3>
                <p className="text-sm leading-relaxed">{f.detail}</p>
                <small className="text-xs text-muted-foreground">{f.evidence}</small>
              </article>
            ))}

            {report.files.map((f, i) => (
              <Collapsible key={i} className="min-w-0 rounded-lg border bg-card p-3">
                <CollapsibleTrigger
                  render={<Button variant="ghost" className="w-full justify-between" />}
                >
                  {f.name}
                  <ChevronDown data-icon="inline-end" />
                </CollapsibleTrigger>
                <CollapsibleContent className="grid gap-3 pt-3" keepMounted>
                  <CodeBlock size="sm">
                    <CodeBlockContent wrap className="max-h-80">
                      {f.text}
                    </CodeBlockContent>
                  </CodeBlock>
                </CollapsibleContent>
              </Collapsible>
            ))}
          </>
        ) : (
          <p className="text-sm leading-relaxed">
            启动异常退出后会自动收集诊断材料，也可以导入已有报告。
          </p>
        )}
      </CardContent>
    </Card>
  )
}
