---
status: accepted
---

# 插件开发由工程 AGENTS.md、SDK 手册、plugin-cli 与 plugin-dev 技能驱动，下线插件工作台

## 背景

插件工作台是一个系统插件：输入栏上有「制作插件」开关，开着时才把它的技能、工具和活动面板放给 Agent（ADR-0041 的硬隔离）。面板里能扫描工程、构建、应用到 Vetta、开关热更新、重载和卸载。

后来这些知识和动作都有了不依赖它的来源。`vetta-plugin-cli init` 在工程里写一份 `AGENTS.md`，Vetta 的 coding-agent 会自动加载 cwd 及其上级的 `AGENTS.md`；手册随工程自己的 `@vetta-org/plugin-sdk` 进 `node_modules`，`vetta-plugin-cli docs` 给出路径，与工程实际编译的 SDK 同版本；`vetta-plugin-cli add` / `watch` / `reload` / `uninstall` 通过 action-rpc 调用运行中的宿主（`plugins.manage` 的 install-from-path、dev-watch、reload 等操作，ADR-0066）。面板里的热更新和安装只是这些宿主动作的薄封装。

硬隔离开关反而成了障碍：不打开开关，Agent 看不到工作台技能，用户得先知道有这个开关。唯一真正的缺口是在空目录里冷启动，此时还没有工程 `AGENTS.md`。

## 决策

1. **下线 `plugin-workbench` 系统插件**，删除其预设包、租户配置、构建脚本中的内置 CLI 步骤，以及质量门禁里针对它的专门规则。不写迁移代码：系统插件从打包资源发现，预设不在了就不会被发现，用户偏好文件里残留的条目无害。
2. **新增内置技能 `plugin-dev`**，只补冷启动：向用户问清 id、名称、问题范围、扩展点和权限，用 `npx -y @vetta-org/plugin-cli@latest init` 起工程，再把 Agent 路由到工程 `AGENTS.md` 和随 SDK 的手册。它不复制手册，用 `docs --check-latest` 保证读到的手册不落后，并要求每个新扩展点实现前重读对应章节。
3. **插件开发走普通对话。** 用户在任意会话里说「做个插件」，Agent 按技能与工程文件工作，不再需要打开某个模式。
4. **`AbilityInstallMode` 保留 `"plugin-workbench"`。** 用户磁盘上的旧生命周期日志行带这个值，读取时仍要能解析；安装发起方（`initiator`）的类型则只剩 `"plugin-cli"`。
5. ADR-0041（硬隔离）与 ADR-0066（开发会话）继续有效。硬隔离是通用平台能力，只是不再有系统插件使用它；开发会话的 CLI 与 overlay 机制不变，现在是唯一的开发入口。

## 备选方案

- **保留工作台，只把技能挪出来。** 面板里只剩安装和热更新两个开关，维护一个系统插件、一套构建与打包只为这点 UI，不值得。
- **保留工作台但取消硬隔离。** 面板价值仍然很薄，且 CLI 已覆盖同样的动作。
- **把手册内嵌进 App 随技能发版。** 手册会与用户工程实际编译的 SDK 不一致，教 Agent 写出宿主或 SDK 还不支持的东西，且错误不会在构建期暴露。放弃。

## 后果

- 用户看到：输入栏的「制作插件」开关和对应活动面板消失；能力页多出内置技能「制作插件」。
- **有意失去免确认安装。** 工作台的「应用到 Vetta」不弹确认，这个特权只来自它是系统插件。把代码装进宿主本应由用户批准，现在 `install:vetta` 会让宿主弹一次确认框，列出权限，用户确认后才安装；改了权限或命令后需要再装一次让用户批准新增权限。
- **宿主版本由 `docs` 询问运行中的 Vetta。** 手册来自 npm 最新版，用户的 Vetta 可能更旧。`vetta-plugin-cli docs` 通过只读操作 `plugins.query { operation: "host" }` 取得宿主的 `PLUGIN_API_VERSION`（主进程经官方插件专用通道返回，不新增清单字段，版本号不变），打印它并与工程 `pluginApiVersion` 对照，Agent 因此在写代码前就知道哪些接口不能用。Vetta 没开或比这个检查更旧时，`docs` 报告「读不到」且不失败，Agent 退回到把 `pluginApiVersion` 提到接口下限、安装报不兼容时让用户升级 Vetta 的老办法。
- 手册和 CLI 的新鲜度从「随 App 发版」变成「随 npm 发版」：需要联网才能拿到最新手册，离线时用工程里已装的那份。
