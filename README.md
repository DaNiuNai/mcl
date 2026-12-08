# PCL 方境重构版

这是参考龙腾猫跃的 Plain Craft Launcher（PCL）独立开发的第三方重构版，使用 Electron、TypeScript 和 React。界面、插画和图标在本项目中重新制作。原作者与赞助入口也可在应用的「更多 → 关于与鸣谢」中找到。[原项目](https://github.com/Meloong-Git/PCL) · [支持原作者](https://meloong.com/afd/a/LTCat) · [原项目使用指南](./LICENCE)

## 开发与构建

需要 Node.js 24 和 pnpm。在仓库根目录运行：

```sh
pnpm install
pnpm dev
```

`pnpm lint` 检查代码规范，`pnpm typecheck` 检查主进程、预加载和 React 界面。执行 `pnpm build` 后可用 `pnpm start` 预览生产构建。平台安装包使用 `pnpm build:mac`、`pnpm build:win` 或 `pnpm build:linux` 生成。

## 首次启动

1. 打开「下载中心 → 原版游戏」，选择游戏版本、实例名、加载器和附加组件。已有游戏可以在「版本管理」添加包含 `versions`、`libraries`、`assets` 的目录。
2. 在「版本管理」选用实例。启动器会检测 Java，在缺少匹配运行时的时候提供安装入口。也可以手动选择 Java 可执行文件。
3. 点击左下角账户按钮选择角色，然后从启动台启动游戏。异常退出后可在「更多 → 运行日志」查看诊断结果。

默认游戏目录是 Electron 用户数据目录下的 `minecraft`。切换已有目录时，启动器会读取 PCL 的实例隔离设置，并识别实例目录内已有的存档和模组。可在实例设置中核对实际隔离策略。

## 实例、组件与整合包

- 游戏清单可筛选正式版、快照、愚人节版和远古版。版本详情可另存客户端或服务端 JAR、查看更新记录、校验原版文件。
- 安装配置支持具体版本的 Forge、NeoForge、Fabric、Quilt 和 LiteLoader，并按相应游戏版本组合 Fabric API、OptiFine 或 OptiFabric。已有实例可从版本管理中修改组件。官方安装器或模组文件也可通过界面手动选择。
- 可以收藏、分类、重命名或移除实例，为实例配置 Java、内存、隔离、窗口、认证服务器和启动参数。导出的启动脚本会重新调用本启动器，并使用本机保存的账户信息。
- 整合包导入支持 Modrinth、CurseForge、HMCL、MultiMC 和 MCBBS 描述文件，也能识别带启动器的嵌套包和完整游戏目录压缩包。需要选装文件或第三方原始文件时，界面会提示选择。
- 「版本管理 → 导出整合包」可逐项选择配置、模组、资源包、光影和存档，保存导出方案，生成 `.mrpack`。共享游戏目录需要显式勾选内容。导出使用的 ZIP 实现支持标准 ZIP 的大小和条目数范围。

## 资源和下载

Modrinth 与 CurseForge 提供来源、类型、版本、加载器和标签筛选。可查看前置项目、下载到推荐实例目录，或在整合包详情中安装。「模组管理」支持查询本地 JAR 对应的项目与更新、批量启停、更新和移入废纸篓。

使用 CurseForge Core API 时，可通过 `MCL_CURSEFORGE_API_KEY` 提供自己的 Key，或在下载页面的「资源来源与中文名称」中为当前会话填写。作者限制第三方分发时，按提示从作者页面获取原文件。中文项目别名可用 JSON 对象扩展，例如 `{"钠":"Sodium"}`。

「设置 → 下载与网络」可选官方或 BMCLAPI 优先，调整文件并发、速度上限，以及直连失败后使用的代理。任务中心显示排队和进行中的任务、安装步骤、速度和传输数。涉及游戏文件的安装顺序执行，另存资源可以同时传输。

## 账户与皮肤

在「玩家账户 → 微软」选择「添加新账户」并点击「登录」。启动器会复制设备代码并打开微软验证页。也可以在其他设备上打开界面显示的网址，输入代码完成授权。返回启动器后即可使用该角色，下次可从账户列表直接选择。凭据通过 Electron 系统安全存储加密。

发布者需使用获准访问 Minecraft 服务且启用设备代码流程的公共客户端应用。在运行 `pnpm build` 或平台打包命令前设置环境变量 `MCL_MICROSOFT_CLIENT_ID`，应用 ID 会随启动器分发。开发时也可在运行 `pnpm dev` 前设置该变量，或在账户页的「登录应用设置」中填写应用 ID。

第三方账户可选择统一通行证服务器 ID，或 Authlib Injector／LittleSkin 的 HTTPS API 地址。在实例设置里可限制该实例使用的登录方式。皮肤页支持离线 PNG、公开玩家皮肤、正版皮肤上传与下载，以及切换账户拥有的披风。

## 主页、帮助与诊断

「设置 → 个性化」支持背景图、音乐、标题、功能入口隐藏和本地／在线主页。可导出 JSON 主页示例。XAML 兼容范围包括卡片、文字及网页链接；主页从安全的数据描述渲染。自定义帮助目录接受 Markdown 文章、JSON 条目和 PCL 的文本类帮助条目。

将 JAR、整合包、主页、日志或崩溃报告 ZIP 拖入窗口，可进入对应的导入流程。诊断会结合实例日志、崩溃报告和 JVM 错误文件显示匹配原因、日志证据及处理建议，支持重新导入和导出脱敏诊断包。

## 发布更新

在「更多 → 关于与鸣谢」填写此重构版自己的 HTTPS 更新源，也可预设 `MCL_UPDATE_URL`。更新源使用 electron-updater 的 generic 发布格式，由发布者提供对应平台的版本清单、安装包及签名。可选择手动检查、启动时提示或自动下载，安装下载好的更新时再重启。Minecraft 正式版和快照的发布提示可分别开启。

## 项目结构

- `src/main/index.ts` 是 Electron 主进程入口。`game/` 管理游戏安装、Java 和启动，`accounts/`、`instances/`、`components/`、`resources/` 和 `modpacks/` 分别管理账户、实例、游戏组件、在线资源和整合包。`downloads/` 负责网络传输和任务队列，`archives/` 负责 ZIP 读写，`desktop/` 提供诊断、更新等桌面功能。
- `src/preload/api/` 按功能组织渲染进程可调用的接口，`src/preload/index.ts` 将它们暴露为 `window.api`。`src/shared/` 存放跨进程使用的数据类型和默认值。
- `src/renderer/src/App.tsx` 组合各页面，`navigation.ts` 定义页面标识。页面和专用组件按功能放在 `components/` 的子目录中，复用组件放在 `components/common/`。页面使用 `components/ui/` 下的 shadcn/ui 组件和 Tailwind CSS 4 工具类。主题入口是 `assets/styles/ui.css`，图片位于 `assets/`。
