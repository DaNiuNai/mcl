import { useEffect, useState } from 'react'
import type { Report } from '../../../shared/desktop'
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
    <section className="extras-panel">
      <h2>崩溃诊断</h2>
      <div className="extras-row">
        <button disabled={busy} onClick={() => void run('current')}>
          分析当前实例
        </button>
        <button disabled={busy} onClick={() => void run('import')}>
          导入日志或报告包
        </button>
        <button disabled={busy || !report?.files.length} onClick={() => void run('export')}>
          导出诊断包
        </button>
      </div>
      {msg && <p role="alert">{msg}</p>}
      {report?.files.length ? (
        <>
          <small>已收集 {report.files.length} 份日志</small>
          {!report.findings.length && <p>未匹配到已知原因，可展开日志查看异常上下文。</p>}
          {report.findings.map((f) => (
            <article key={f.title}>
              <h3>{f.title}</h3>
              <p>{f.detail}</p>
              <small>{f.evidence}</small>
            </article>
          ))}
          {report.files.map((f, i) => (
            <details key={i}>
              <summary>{f.name}</summary>
              <pre>{f.text}</pre>
            </details>
          ))}
        </>
      ) : (
        <p>启动异常退出后会自动收集诊断材料，也可以导入已有报告。</p>
      )}
    </section>
  )
}
