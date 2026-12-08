import { ChevronDown } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldLabel, FieldSet } from '@renderer/components/ui/field'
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
import type { PackExportOptions, PackExportItem } from '@shared/catalog'
export default function PackExport({ versionId }: { versionId: string }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <Card>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <Collapsible open={open} onOpenChange={setOpen} disabled={!versionId}>
          <CollapsibleTrigger render={<Button variant="outline" />}>
            {open ? '收起导出选项' : '导出整合包'}
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-4">
            <Editor key={versionId} id={versionId} />
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
    </Card>
  )
}
function Editor({ id }: { id: string }): React.JSX.Element {
  const [items, setItems] = useState<PackExportItem[]>()
  const [options, setOptions] = useState<PackExportOptions>({
    name: id,
    version: '1.0',
    summary: '',
    bundle: false,
    files: []
  })
  const [shared, setShared] = useState(false)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  useEffect(() => {
    let alive = true
    Promise.all([window.api.exportableFiles(id), window.api.exportSharesRoot(id)]).then(
      ([files, usesShared]) => {
        if (alive) {
          setItems(files)
          setShared(usesShared)
          setOptions((v) => ({
            ...v,
            files: usesShared
              ? []
              : files
                  .filter((f) => !f.path.startsWith('saves/') && f.path !== 'servers.dat')
                  .map((f) => f.path)
          }))
        }
      },
      (e) => {
        if (alive) setStatus(e.message)
      }
    )
    return () => {
      alive = false
    }
  }, [id])
  const selected = new Set(options.files)
  const groups = Map.groupBy(
    (items ?? []).filter((f) => f.path.toLowerCase().includes(query.toLowerCase())),
    (f) => f.path.split('/')[0]
  )
  function select(paths: string[], value: boolean): void {
    for (const path of paths)
      if (value) selected.add(path)
      else selected.delete(path)
    setOptions({ ...options, files: [...selected] })
  }
  async function run(action: 'export' | 'load' | 'save'): Promise<void> {
    setBusy(true)
    setStatus('')
    try {
      if (action === 'export') {
        if (await window.api.exportInstancePack(id, options)) setStatus('整合包已导出。')
      } else if (action === 'save') await window.api.packPreset(options)
      else {
        const preset = await window.api.packPreset()
        if (preset) {
          const allowed = new Set(items?.map((f) => f.path))
          setOptions({ ...preset, files: preset.files.filter((p) => allowed.has(p)) })
        }
      }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <FieldSet disabled={busy || !items} className="flex min-w-0 flex-col gap-4">
      <small className="text-xs text-muted-foreground">
        导出范围包括游戏配置、模组、资源包和勾选的存档。OptiFine 安装器不随包分发。
      </small>
      {shared && (
        <p className="text-sm leading-relaxed">
          此实例与其他实例共用游戏目录，请勾选本次要导出的文件。
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="pack-export-options-name">整合包名称</FieldLabel>
          <Input
            value={options.name}
            maxLength={100}
            onChange={(e) => setOptions({ ...options, name: e.target.value })}
            id="pack-export-options-name"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="pack-export-options-version">版本</FieldLabel>
          <Input
            value={options.version}
            maxLength={80}
            onChange={(e) => setOptions({ ...options, version: e.target.value })}
            id="pack-export-options-version"
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="pack-export-options-summary">简介</FieldLabel>
        <Input
          value={options.summary}
          onChange={(e) => setOptions({ ...options, summary: e.target.value })}
          id="pack-export-options-summary"
        />
      </Field>
      <FieldLabel className="w-fit font-normal">
        <Checkbox
          disabled={busy || !items}
          checked={options.bundle}
          onCheckedChange={(checked) => setOptions({ ...options, bundle: checked })}
        />
        打包本地资源文件（关闭时从 Modrinth 匹配下载信息）
      </FieldLabel>
      <Input
        type="search"
        placeholder="筛选要包含的文件"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="筛选要包含的文件"
      />
      <div className="grid max-h-80 gap-2 overflow-auto">
        {[...groups].map(([group, files]) => (
          <Collapsible key={group} className="min-w-0 rounded-lg border bg-card p-3">
            <CollapsibleTrigger
              render={<Button variant="ghost" className="w-full justify-between" />}
            >
              {group} · {files.length} 项
              <ChevronDown data-icon="inline-end" />
            </CollapsibleTrigger>
            <CollapsibleContent className="grid gap-3 pt-3" keepMounted>
              <FieldLabel className="w-fit font-normal">
                <Checkbox
                  disabled={busy || !items}
                  checked={files.every((f) => selected.has(f.path))}
                  onCheckedChange={(checked) =>
                    select(
                      files.map((f) => f.path),
                      checked
                    )
                  }
                />
                选择此组
              </FieldLabel>
              {files.map((f) => (
                <FieldLabel key={f.path} className="w-fit font-normal">
                  <Checkbox
                    disabled={busy || !items}
                    checked={selected.has(f.path)}
                    onCheckedChange={(checked) => select([f.path], checked)}
                  />
                  {f.path}
                </FieldLabel>
              ))}
            </CollapsibleContent>
          </Collapsible>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void run('load')} variant="outline">
          读取配置
        </Button>
        <Button onClick={() => void run('save')} variant="outline">
          保存配置
        </Button>
        <Button
          disabled={!options.name.trim() || !options.version.trim()}
          onClick={() => void run('export')}
        >
          {busy ? '处理中…' : '导出 .mrpack'}
        </Button>
      </div>
      <Alert role="status">
        <AlertDescription>
          {status || (items ? `已选 ${selected.size} 个文件` : '正在读取实例…')}
        </AlertDescription>
      </Alert>
    </FieldSet>
  )
}
