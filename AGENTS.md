# Repository Guidelines

本项目是 **PCL 方境重构版**（`mcl`），基于 Electron、TypeScript、React、Tailwind CSS 4 与 shadcn/ui 开发的 Minecraft Java 版第三方启动器。

## 项目结构

- `src/main/index.ts` 管理 Electron 主窗口、应用生命周期、自定义协议（`mcl-media`）与核心 IPC 入口。主进程按功能拆分为以下子目录：
  - `accounts/`：微软设备代码登录、第三方认证、皮肤与披风管理
  - `archives/`：ZIP 读写实现
  - `components/`：游戏组件目录、加载器（Forge / NeoForge / Fabric / Quilt / LiteLoader）与安装器
  - `desktop/`：自定义主页与帮助内容、崩溃诊断、工具箱、应用更新
  - `downloads/`：网络传输、镜像源 / 代理与并发任务队列
  - `game/`：游戏元数据扫描、Java 运行时、版本安装、原生库、启动、日志与联机
  - `instances/`：多游戏目录管理、实例配置与隔离策略
  - `modpacks/`：整合包格式解析、安装、导出与隐私脱敏
  - `resources/`：Modrinth / CurseForge 资源检索、下载、本地模组更新与 IPC
- `src/preload/` 通过 `contextBridge` 暴露渲染进程接口：`ipc.ts` 封装 `launcher:*` 的调用与事件监听，`api/` 按功能定义接口模块（`accounts.ts`、`components.ts`、`desktop.ts`、`instances.ts`、`launcher.ts`、`resources.ts`），`index.ts` 汇总暴露为 `window.api` 并导出 `LauncherAPI`，`index.d.ts` 声明全局类型。
- `src/shared/` 存放跨进程共用的类型与默认值（`launcher.ts`、`instances.ts`、`components.ts`、`catalog.ts`、`desktop.ts`）。
- `src/renderer/` 存放渲染进程代码与页面入口：`index.html` 定义页面挂载点与 CSP；`src/main.tsx` 引入全局样式并包裹 `TooltipProvider` 与 `Toaster`；`src/App.tsx` 组合侧边栏壳层与各页面，`src/navigation.ts` 定义页面标识。
  - 业务页面与功能组件放在 `src/renderer/src/components/` 对应子目录（`accounts/`、`downloads/`、`home/`、`instances/`、`more/`、`multiplayer/`、`settings/`），通用封装放在 `components/common/`。
  - `components/ui/`、`assets/styles/ui.css`、`hooks/`（`use-mobile.ts`、`use-highlighted-code.ts`）与 `lib/`（`utils.ts`、`highlighter.tsx`）由 shadcn CLI（配置位于根目录 `components.json`）生成，保留官方生成结果；静态资源放在 `assets/`。
- 路径别名：渲染进程（`electron.vite.config.ts` 与 `tsconfig.web.json`；根目录 `tsconfig.json` 亦为 shadcn CLI 声明了 `@renderer/*`）支持 `@renderer/*`（指向 `src/renderer/src/*`）和 `@shared/*`（指向 `src/shared/*`）；主进程与预加载脚本使用相对路径导入 `src/shared/`。
- `resources/` 存放运行时资源（如图标、`updater-default.yml` 与 `shadcn-LICENSE.txt`），`build/` 存放打包图标与 macOS 权限配置。`out/` 和 `dist/` 是构建输出目录。`.tmp/`（本地参考与临时目录）与 `.agents/`（本地代理配置与技能）均已忽略，勿修改或提交。

## 本地开发与构建

需要 Node.js 24 和 pnpm。

- `pnpm install`：安装依赖并准备 Electron 运行环境。
- `pnpm dev`：启动支持热更新的开发窗口。
- `pnpm lint`：运行 ESLint（Flat Config 位于 `eslint.config.mjs`，默认启用 `--cache`）。
- `pnpm format`：使用 Prettier 格式化全仓库文件（`.prettierignore` 已排除 shadcn CLI 生成的 `components/ui/`、`assets/styles/ui.css`、`hooks/` 与 `lib/`）；局部格式化可用 `pnpm exec prettier --write <文件路径>`。
- `pnpm typecheck`：依次执行 `typecheck:node`（主进程、预加载与共享类型）和 `typecheck:web`（渲染进程、预加载与共享类型）。
- `pnpm build`：先执行 `typecheck`，再通过 `electron-vite` 编译到 `out/`；随后可用 `pnpm start` 预览编译产物。
- 打包命令：`pnpm build:unpack`（生成未打包目录）、`pnpm build:win`、`pnpm build:mac`、`pnpm build:linux`。注意 `build:mac` 与 `build:linux` 跳过类型检查，打包前须先运行 `pnpm typecheck`。

### 常用环境变量

- `MCL_USER_DATA`：仅开发模式生效，用于指定独立的 Electron `userData` 目录以隔离测试数据。
- `MCL_MICROSOFT_CLIENT_ID`：微软登录的公共客户端应用 ID；在 `pnpm build` 或平台打包前设置会编译注入应用，开发时也可在 `pnpm dev` 前设置。
- `MCL_CURSEFORGE_API_KEY`：CurseForge Core API Key。
- `MCL_UPDATE_URL`：预设应用自动更新源 URL。

## 前端 UI 与样式约定

- UI 组件基于 `components.json` 中的 shadcn/ui `base-nova` 风格（底层使用 `@base-ui/react`，**非 Radix UI**）、Tailwind CSS 4（`@tailwindcss/vite`）与 `lucide-react` 图标库。
- 组合触发器或替换宿主元素时使用 Base UI 的 `render` 属性（如 `<CollapsibleTrigger render={<Button variant="outline" />} />`），不要使用 Radix 的 `asChild`。
- 样式统一使用 Tailwind 工具类与 `assets/styles/ui.css` 中的语义化 CSS 变量（如 `bg-background`、`text-muted-foreground`、`border`）；强调色由 `App.tsx` 动态写入 `--primary` 与 `--ring`。避免新增独立 CSS 文件或硬编码颜色值，不要随意手改 shadcn CLI 生成的文件。
- 增补基础组件优先使用 shadcn CLI（如 `pnpm dlx shadcn@latest add <组件名>`）；全局提示使用 `components/ui/toast` 的 `toast.add(...)`，图标统一从 `lucide-react` 引入。

## 代码风格与安全约定

- 遵循 `.editorconfig` 与 `.prettierrc.yaml`：UTF-8、LF、2 空格缩进、单引号、省略分号、禁用尾逗号（`trailingComma: none`）、行宽 100。业务代码须遵守 `@electron-toolkit/eslint-config-ts`（包含为函数声明显式返回类型，如 `(): React.JSX.Element`、`(): Promise<void>`；`eslint.config.mjs` 仅对 shadcn 生成文件放宽显式返回类型与 `react-refresh` 规则）。
- 业务 React 组件及其文件、TypeScript 类型 / 接口采用 `PascalCase`（如 `Home.tsx`、`InstanceManager.tsx`、`LauncherState`）；主进程、预加载、样式以及 shadcn 生成的 `components/ui/`、`hooks/`、`lib/` 文件采用 `kebab-case`（如 `java-runtime.ts`、`ui.css`、`alert-dialog.tsx`）；函数与变量采用 `camelCase`（如 `createWindow`）。
- 窗口安全与 IPC 约定：渲染进程保持 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`，`src/renderer/index.html` 配置严格 CSP（新增外部图片或媒体来源须同步检查 CSP 与 `mcl-media:` 协议）。所有 IPC 处理器（`launcher:*`、`launcher:instance:*`、`components:*`、`resources:*`、`catalog:*`）须校验请求来自主窗口的 `mainFrame`；新增或修改接口时同步更新主进程处理器、`src/preload/api/` 和 `src/shared/` 类型定义。

## 测试与验证

仓库尚未配置自动化测试框架或覆盖率门槛。提交改动前请执行：

1. 运行 `pnpm lint` 和 `pnpm typecheck`（涉及构建配置、Tailwind/shadcn 集成或打包流程时再运行 `pnpm build`）。
2. 运行 `pnpm dev` 手动验证改动（需要干净环境时可通过 `MCL_USER_DATA` 指定临时目录）。
3. 修改 IPC 或跨进程状态时，确认主进程、预加载 API 与共享类型一致，并在界面中实际触发对应功能进行验证。

## 提交与拉取请求

- 提交标题使用简短明确的中文说明，可按需使用 Conventional Commits 前缀。
- PR 描述写明改动原因、验证步骤和结果；有关联 issue 时附链接，涉及可见界面变化时附截图。
