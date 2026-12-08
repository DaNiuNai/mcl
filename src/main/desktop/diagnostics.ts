import { open, readdir, stat, readFile, rename, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, join } from 'node:path'
import { app, dialog, type BrowserWindow } from 'electron'
import { ZipArchive } from '../archives/zip-reader'
import { writeZip } from '../archives/zip-writer'
import { redact } from '../game/logs'
import { saveJson } from './content'
import type { Report } from '../../shared/desktop'
const limit = 1024 * 1024
const rules: [RegExp, string, string][] = [
  [
    /OutOfMemoryError|Could not reserve enough space|insufficient memory|Native memory allocation .*failed/i,
    '可用内存不足',
    '检查分配给实例的最大内存。Java 堆耗尽时可适当增加，系统内存不足时应降低分配并关闭其他程序。'
  ],
  [
    /UnsupportedClassVersionError|class file version .*only recognizes|requires Java (?:version )?\d+/i,
    'Java 版本不匹配',
    '在实例设置中选择与游戏、加载器和模组兼容的 Java 主版本，或安装对应运行时。'
  ],
  [
    /GLFW error 6554[23]|OpenGL .*not supported|Pixel format not accelerated|Failed to create window|Failed to initialize GLFW/i,
    '显卡或图形环境异常',
    '检查图形驱动、OpenGL 支持及显示环境。尝试停用光影和渲染优化模组。'
  ],
  [
    /Incompatible mod set|Mod resolution encountered|requires .*which is missing|Missing mandatory dependencies|requires .*but only|ModLoadingException/i,
    '模组依赖或版本不兼容',
    '按日志中的模组名与版本要求安装前置，核对 Minecraft 版本和加载器，再重试。'
  ],
  [
    /DuplicateModsFoundException|Found duplicate mods|duplicate mod ID/i,
    '检测到重复模组',
    '在实例模组列表中检查同一模组的不同版本，保留兼容的一份。'
  ],
  [
    /MixinApplyError|MixinTransformerError|InjectionError|Mixin apply .* failed/i,
    '模组注入冲突',
    '检查异常行中的 mixin 配置和模组名，尝试更新或逐一停用最近更改的模组。'
  ],
  [
    /UnsatisfiedLinkError|no .* in java.library.path|incompatible architecture|wrong ELF class/i,
    '原生库与运行环境不匹配',
    '核对 Java 与 CPU 架构，修复游戏文件后重新启动。'
  ],
  [
    /ZipException|Invalid or corrupt jarfile|ClassNotFoundException|NoClassDefFoundError/i,
    '类库缺失或 JAR 损坏',
    '校验游戏文件，并检查日志指出的模组或依赖。'
  ],
  [
    /AccessDeniedException|Permission denied|Read-only file system/i,
    '游戏目录无法读写',
    '检查实例目录权限，或将实例移至当前账户可写的位置。'
  ],
  [
    /No space left on device|磁盘空间不足/i,
    '磁盘空间不足',
    '释放游戏目录所在磁盘的空间，再重试安装或启动。'
  ],
  [
    /ConcurrentModificationException|Ticking entity|Ticking block entity/i,
    '存档或模组运行异常',
    '先备份存档，检查崩溃报告中的实体、坐标和模组信息。'
  ],
  [
    /Unrecognized VM option|Could not create the Java Virtual Machine/i,
    'JVM 参数无效',
    '检查该实例的 JVM 参数和所选 Java 是否兼容。'
  ]
]
export function analyze(files: Report['files']): Report {
  const clean = files.slice(0, 20).map((f) => ({ name: f.name, text: redact(f.text) }))
  const findings: Report['findings'] = []
  for (const [pattern, title, detail] of rules) {
    for (const f of clean) {
      const match = pattern.exec(f.text)
      if (match) {
        const start = f.text.lastIndexOf('\n', match.index) + 1
        findings.push({
          title,
          detail,
          evidence: f.name + ' · ' + f.text.slice(start, start + 320).split('\n')[0]
        })
        break
      }
    }
  }
  return { files: clean, findings }
}
async function tail(file: string): Promise<string> {
  const h = await open(file, 'r')
  try {
    const info = await h.stat()
    if (!info.isFile()) throw Error('请选择日志文件')
    const n = Math.min(info.size, limit),
      b = Buffer.alloc(n),
      { bytesRead } = await h.read(b, 0, n, info.size - n)
    let text = b.subarray(0, bytesRead).toString('utf8')
    if (info.size > n) {
      const first = text.indexOf('\n')
      text = first < 0 ? '[省略超长单行]' : text.slice(first + 1)
    }
    return text
  } finally {
    await h.close()
  }
}
export async function collectCrash(
  workDir: string,
  launchFile?: string,
  since = 0
): Promise<Report> {
  const files: Report['files'] = []
  for (const [dir, pattern, count] of [
    [join(workDir, 'crash-reports'), /\.txt$/i, 2],
    [join(workDir, 'logs'), /^(latest|debug|launcher-.*)\.log$/i, 3],
    [workDir, /^hs_err_pid\d+\.log$/, 1]
  ] as const) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    const dated = await Promise.all(
      entries
        .filter((x) => x.isFile() && pattern.test(x.name))
        .map(async (x) => ({
          file: join(dir, x.name),
          time: (await stat(join(dir, x.name)).catch(() => null))?.mtimeMs ?? 0
        }))
    )
    for (const x of dated
      .filter((x) => x.time >= since - 2000)
      .sort((a, b) => b.time - a.time)
      .slice(0, count)) {
      files.push({ name: basename(x.file), text: await tail(x.file).catch(() => '') })
    }
  }
  if (launchFile && !files.some((x) => x.name === basename(launchFile)))
    files.push({ name: basename(launchFile), text: await tail(launchFile).catch(() => '') })
  return analyze(files)
}
const lastFile = (): string => join(app.getPath('userData'), 'last-crash.json')
let report: Report | undefined
export async function rememberCrash(value: Report): Promise<void> {
  report = value
  await saveJson(lastFile(), value)
}
export async function lastCrash(): Promise<Report | null> {
  if (report) return report
  try {
    return JSON.parse(await readFile(lastFile(), 'utf8')) as Report
  } catch {
    return null
  }
}
export async function importReport(file: string): Promise<Report> {
  if (extname(file).toLowerCase() !== '.zip')
    return analyze([{ name: basename(file), text: await tail(file) }])
  const zip = await ZipArchive.open(file, 512 * limit)
  try {
    const logs = zip.entries
      .filter(
        (e) => /\.(txt|log)$/i.test(e.name) && e.name !== '分析结果.txt' && e.size <= 64 * limit
      )
      .slice(0, 20)
    if (!logs.length) throw Error('压缩包中未找到可读取的日志或崩溃报告。')
    const files: Report['files'] = []
    if (logs.reduce((n, e) => n + e.size, 0) > 256 * limit)
      throw Error('日志包体积过大，请单独导入崩溃报告。')
    for (const entry of logs)
      files.push({ name: basename(entry.name), text: await zip.readTextTail(entry, limit) })
    return analyze(files)
  } finally {
    await zip.close()
  }
}
export async function exportReport(win: BrowserWindow, value: Report): Promise<void> {
  if (!value.files.length) throw Error('请先读取或导入运行日志。')
  const { filePath } = await dialog.showSaveDialog(win, {
    defaultPath: 'Minecraft-诊断报告.zip',
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  })
  if (!filePath) return
  const temp = join(dirname(filePath), '.' + randomUUID() + '.zip')
  try {
    await writeZip(temp, [
      {
        name: '分析结果.txt',
        data: Buffer.from(
          value.findings.map((x) => x.title + '\n' + x.evidence + '\n' + x.detail).join('\n\n') ||
            '未匹配到已知原因。'
        )
      },
      ...value.files.map((x, i) => ({
        name: 'logs/' + i + '-' + basename(x.name),
        data: Buffer.from(redact(x.text))
      }))
    ])
    await rename(temp, filePath)
  } finally {
    await rm(temp, { force: true })
  }
}
