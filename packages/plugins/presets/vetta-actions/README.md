# Vetta Actions

Vetta 官方 App Action 插件。当前已迁移 Desktop 全部 App Action 域：

- 首批：`general`、`agent`、`downloads`、`updater`、`webhook`
- 第二批：`skills`（产品文案：能力）、`shortcuts`、`im`、`mcp`、`models`、`projects`、`knowledge`、`plugins`
- 第三批：`batch-tasks`、`scheduler`、`appearance`、`navigation`
- 存储：`storage`（扫描 Vetta 数据目录；清理只认扫描给出的 id，由用户在审批框勾选）
- 蜂巢技能：`swarm-skills`（读取、新建、修改、删除；列出走 `skills.query` 的 `list` 加 `swarm: true`）

均通过 `publicId` 注册稳定公共 id。Desktop 已不再提供静态领域 Action；本插件（及后续官方 Action 插件）是这些公共 id 的实现来源。

19 个域、41 个 Action 通过 `src/action-usage.ts` 统一提供 `usage`：作用对象、何时使用、何时不用、替代路径。该说明随 search / describe 返回，帮助区分操作 Vetta 本身与开发用户项目；不参与审批或运行控制。新增域需补充使用说明，已有域使用 `createVettaActionRegistrar` 注册，避免漏掉发现阶段的边界。

**能力（原技能）**：公共 id 仍为 `skills.*` 以保持兼容；title/summary/keywords 使用「能力」。
`skills.manage` 支持 `install-from-market`（type + slug）。

**蜂巢技能**：`swarm-skills.manage` 的新建、修改、删除每次都要用户审批（新建看完整文件、修改看差异、
删除看名字与说明），拒绝时 CLI 以 `ACTION_REJECTED` 非 0 退出且不写入。写入由宿主执行，强制
`disable-model-invocation: true` 与合法颜色，同名已存在时新建失败；内置「蜂巢」只读。
Agent 用法：`vetta action run swarm-skills.query '{"operation":"help"}'`。

**密钥类字段**：`models.upsert-provider` 的 `apiKey`、`mcp.upsert` 的 env/headers、
`webhook` 的 `signSecret`、`im.set-feishu-config` 的 `appSecret` 等应由用户在审批弹窗手填；
Agent 调用时请省略，不要把真实密钥写进 RPC 参数。

Catalog 冲突策略：同一 action id **先注册为准**，后到者只记日志。

**存储清理技能**：`agent/skills/vetta-storage-cleanup` 教 Vetta 先扫描、按证据判断、一次提交清单。
设置页「让 Vetta 清理」会在新会话输入框预填 `@skill:` 标记引用它，改名要同步桌面端 `settings.json` 的 `storage.assistMessage`。
可清理范围与删除规则在宿主代码里，不写进技能（ADR-0163）。

本插件只通过受信任的 `ctx.official` 能力读写宿主数据。写操作仍由宿主根据 `effect`
统一审批，并复用宿主已有的领域审批界面。引用实体的写操作通过 `assertReady` 在审批前
确认实体存在。远端更新、签名和灰度服务暂不在本插件内实现。
