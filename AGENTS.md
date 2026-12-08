# Repository Guidelines

## 项目结构

- `src/main/index.ts` 管理 Electron 窗口、应用生命周期和 IPC 注册。主进程模块按功能放在 `src/main/` 的子目录中，如 `game/`、`instances/` 和 `modpacks/`。
- `src/preload/api/` 按功能定义窗口接口，由 `src/preload/index.ts` 汇总并暴露给渲染进程。`src/preload/index.d.ts` 根据该入口的类型声明 `window.api`。`src/shared/` 存放跨进程共用的类型和默认值。
- `src/renderer/src/` 存放 React 界面。页面和组件放在 `components/` 下对应的功能目录，通用组件放在 `components/common/`，样式放在 `assets/styles/`，图片放在 `assets/`。渲染进程可用 `@renderer/` 导入界面模块，用 `@shared/` 导入跨进程定义。
- `resources/` 存放运行时资源，`build/` 存放打包图标和 macOS 权限配置。`out/` 和 `dist/` 是生成目录。

## 本地开发与构建

- `pnpm install` 安装依赖。运行 `pnpm dev` 启动支持热更新的开发窗口。
- `pnpm lint` 运行 ESLint。`pnpm typecheck` 分别检查主进程与预加载脚本，以及渲染进程的类型。
- `pnpm build` 执行类型检查并编译到 `out/`。随后用 `pnpm start` 预览编译结果。
- 按目标平台运行 `pnpm build:mac`、`pnpm build:win` 或 `pnpm build:linux` 生成安装包。macOS 和 Linux 打包脚本跳过类型检查，打包前先运行 `pnpm typecheck`。

## 代码风格与命名

使用 UTF-8、LF 和两个空格缩进。React 组件及其文件采用 PascalCase，如 `Versions.tsx`。函数和变量采用 camelCase，如 `createWindow`。Prettier 配置使用单引号、省略分号和尾逗号，目标行宽为 100。可用 `pnpm exec prettier --write <文件路径>` 格式化本次修改的文件。

## 测试与验证

仓库尚未配置自动化测试框架、测试文件命名规则或覆盖率门槛。提交代码前运行 `pnpm lint` 和 `pnpm typecheck`，再用 `pnpm dev` 验证改动。修改 IPC 时，点击窗口中的 **Send IPC**，确认启动应用的终端输出 `pong`。

## 提交与拉取请求

当前历史仅有“初始提交”，尚无固定提交前缀。提交标题用简短动词短语说明改动，如“修复窗口重复创建”。PR 描述写明改动原因、验证步骤和结果。有对应 issue 时附链接，涉及可见界面变化时附截图。

## 代理协作

使用简体中文回复。需求不明确时先向用户提问。除程序自动读写外，在工作区外读写文件须经用户明确同意。使用 Homebrew 安装软件前须征得同意。禁止在本地构建 Docker 镜像。
