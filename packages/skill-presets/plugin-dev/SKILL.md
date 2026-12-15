---
name: plugin-dev
description: Create, modify, or debug a Vetta desktop plugin. Use when the user wants to build a plugin, write a Vetta plugin, change their own plugin, edit plugin.json, or debug a plugin that does not take effect after install (e.g. "make a plugin", "做个插件", "改一下我的插件"), or wants to scaffold a plugin project from an empty directory. Not for installing a published plugin (use install-ability) or authoring a Skill (use create-skill).
metadata:
  version: 1.0.0
  author: Vetta
  category: 开发
---

# 制作 Vetta 插件

插件手册随插件工程自己的 `@vetta-org/plugin-sdk` 发布，与工程实际编译的 SDK 版本一致。本 skill 不复述手册，只负责把你带到手册面前，并把插件装进本机。**没读过手册就写 SDK API，一律禁止**：凭记忆写出的调用很容易装上却不能用。

## 1. 工程里已有 AGENTS.md

当前目录或任一上级目录有插件工程的 `AGENTS.md`（`init` 生成），它已在你的上下文里。按它办，本 skill 只补下面的「保鲜」和「安装」两步。

## 2. 空目录冷启动

下列各项**必须问用户，不能臆测**：

| 项 | 原因 |
| --- | --- |
| 插件 `id` | 全局唯一，装后难改 |
| 展示名 `name` | 用户可见品牌 |
| 要解决的问题 / MVP 范围 | 避免一次做成全家桶 |
| 扩展点类型（用户没说时） | 侧栏面板、输入栏按钮、Agent 工具、文件预览等 |
| `permissions` 列表 | 先对照手册 `permissions.md` 向用户解释每一项，再写入 |

然后：

```bash
npx -y @vetta-org/plugin-cli@latest init --id <id> --name "<name>" <dir>
cd <dir> && npm install
```

读生成的 `AGENTS.md`，再进入第 3 步。

## 3. 读手册：要新，要按需

在工程目录里：

```bash
npx -y @vetta-org/plugin-cli@latest docs --check-latest
```

用 `@latest` 是为了即使工程钉了旧 CLI，也跑最新逻辑。输出会给出 `manualDir`（手册目录）。若报告手册落后（`Manual is behind`），照它打印的命令升级 `@vetta-org/plugin-sdk`，再重跑一遍 `docs`。不要硬编码 `node_modules` 路径。

先读 `{manualDir}/README.md`，再只读所选扩展点对应的章节，不要通读：

| 用户意图 | 章节 |
| --- | --- |
| 首次写代码、构建、安装调试 | `getting-started.md` |
| 改 `plugin.json`、贡献智能体与团队、设置项 | `manifest.md` |
| 选权限、向用户解释授权 | `permissions.md` |
| 侧栏面板、工作区视图、输入栏按钮、新会话页、文件预览、全局弹层、`notify` | `ui-slots.md` |
| Agent 工具、读写文件、对话、`command.run`、i18n | `conversation-and-agent.md` |
| 消息下方卡片 | `message-cards.md` |
| 调用用户的模型、模型选择器 | `ai.md` |
| 插件自带 MCP | `mcp.md` |
| 浏览器、宿主动作 | `browser.md`、`app-actions.md` |
| 样式、布局逃逸、缓存、不生效 | `styling-and-pitfalls.md` |

实现每一个新的扩展点之前，都重读它的那一章。

## 4. 宿主兼容

手册会用 `Plugin API ^x.y.z` 标出较新的接口，而用户的 Vetta 可能比手册旧。`npx vetta-plugin-cli docs` 会打印正在运行的 Vetta 支持的 Plugin API 版本：手册标注高于它的接口不要用，除非用户同意先升级 Vetta。

`docs` 若说读不到宿主版本（Vetta 没开，或比这个检查更旧），就退回老办法：用到某个接口时把 `plugin.json` 的 `pluginApiVersion` 提到它的下限；安装若报宿主不兼容，说明 Vetta 太旧，告诉用户升级，不要绕开。

## 5. 安装与迭代

```bash
npm run install:vetta      # 构建、打包、vetta-plugin-cli add .
npx vetta-plugin-cli watch # 热更新；--stop 结束
```

- `install:vetta` 会让宿主弹一次确认，列出权限，这是预期行为，让用户确认即可。
- 改了权限或命令后，重跑 `install:vetta`，让用户批准新增权限；只改代码靠 `watch` 热更新即可。
- 覆盖升级会挂成待应用版本，用 `npx vetta-plugin-cli reload <id>` 应用；卸载用 `npx vetta-plugin-cli uninstall`。
- 退出码 `3` 是连不上宿主：让用户确认 Vetta 桌面端在运行，不要反复重试。
- 严禁手改 `~/.vetta/plugins/` 下的任何文件，它由宿主维护。

## 6. 交付前自检

每一项的细节以手册对应章节为准，这里不复述：

- 用到的每个 API 都在 `permissions` 里声明（`permissions.md`）。
- 会话页 UI 和工具写了合理的 `scope_use`（`ui-slots.md`、`conversation-and-agent.md`）。
- 样式只用 Tailwind className，不写全局 CSS（`styling-and-pitfalls.md`）。
- 面板类 slot 里不用 viewport `fixed`，也不 portal 到 `document.body`（`styling-and-pitfalls.md`）。
- 所有可能失败的路径，catch 里都调 `ctx.ui.notify({ message, error })`，不吞原始 error（`ui-slots.md`）。
- 用户工程里没有 `workspace:*` 依赖（`getting-started.md`）。
- 用户可见文案走 i18n（`conversation-and-agent.md`）。
