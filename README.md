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

1. 在「下载中心 → 原版游戏」选择 Minecraft 版本，可按需安装 Fabric 或 Quilt。已有游戏的用户可在「设置 → 启动设置」选择包含 `versions`、`libraries` 和 `assets` 的游戏目录。
2. 在「版本管理」选择实例。启动器会检测 Java，可安装匹配的 Mojang 运行时，或指定系统 Java 的可执行文件。
3. 点击左下角账户切换角色。从启动台启动游戏，在「更多」中查看日志。

默认游戏目录位于 Electron 用户数据目录的 `minecraft` 子目录，实际路径显示在启动台。配置、安装记录和服务器收藏会在退出时保留。打开版本隔离后，存档和模组写入对应实例。导入的整合包始终使用独立目录。

## 游戏与资源

- 支持正式版、快照版和历史版本的清单、安装、文件校验、取消任务及再次安装时复用已校验文件。
- Modrinth 资源可按游戏版本、加载器和关键词筛选，下载时可选择保存位置。本地 `.mrpack` 支持原版、Fabric、Quilt 依赖。Forge 和 NeoForge 提供官方安装器入口。
- 「版本管理」支持导入、启用和停用本地模组。「多人联机」支持保存服务器、直接加入和发现已对局域网开放的世界。
- 设置中可调整最大游戏内存、游戏目录、版本隔离和界面配色。任务中心显示安装阶段及失败原因。

## 微软账户

发布者需要使用获准访问 Minecraft 服务的微软公共客户端应用，启用设备代码流程。可通过 `MCL_MICROSOFT_CLIENT_ID` 预设客户端 ID，也可在「玩家账户 → 微软账户」填写。授权在系统浏览器进行，启动器校验游戏权益与角色档案，并通过 Electron 的系统安全存储保存登录凭据。

## 项目结构

- `src/main/` 实现游戏安装与启动、Java 管理、账户、日志、资源服务和 Electron IPC。
- `src/preload/` 提供受限的类型化窗口接口，`src/shared/` 定义共享数据结构。
- `src/renderer/src/` 实现 React 页面、界面样式和原创美术资源。
