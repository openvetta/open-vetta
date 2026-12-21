# Vetta Swarm 实施计划

> 本文把 [core-model.md](core-model.md) 与 [contracts.md](contracts.md) 拆成可以依次交付的阶段。每个阶段写明目标、代码入口、交付物和验收标准。代码入口是写作时（2026-12-17）核实过的位置，动手前以当前源码为准。

## 实施须知

- **规则优先级**：仓库根目录的 `AGENTS.md` 与 `CLAUDE.md` 优先于本文。尤其是：原子化提交、提交前检查、提交信息写「为什么」、不 amend、不 `--no-verify`、未经许可不 push。
- **分支**：在 `feat/swarm` 分支或基于它的分支上开发，不在 `dev` 上直接提交。
- **ADR**：每个阶段落地时，按 `docs/adr/` 现有格式记录该阶段的架构变更（背景、决策、备选方案、后果）。本文与核心模型不是 ADR，不能替代它。
- **测试**：行为改动必须带测试，按 `vetta-testing` 技能决定范围；测试断言用户能观察到的行为，不断言实现细节。
- **界面**：新增文案同时写英文与简体中文。桌面界面由用户自己验收；不要擅自启动 `verify:ui:*` 或替用户启停 dev 实例，需要时先征得同意。
- **不变量**：[core-model.md 的「不变量」](core-model.md#不变量) 每一条都应有对应的测试。
- **偏离设计**：实现中发现设计走不通时，先停下来说明原因与备选方案，获得确认后同时修改核心模型与本文，不要只改代码。

## 阶段总览

| 阶段 | 内容 | 依赖 | 用户可见 |
|---|---|---|---|
| 0a | 模拟模型与主进程压测，得出基线 | 无 | 否 |
| 0b | 已知性能热点 | 无（可与 0a 并行） | 工作流标签卡更流畅 |
| 0c | 工作副本与落地协议 | 无 | 否（尚无入口） |
| 1 | 从 Agent Team 抽出协调规则与智能体档案存储 | 无 | 否 |
| 2 | Swarm 内核与界面，放在实验开关后 | 0a 结论、0c、1 | 开关打开后可用 |
| 3 | 外部 agent 所需的通用能力与示例技能 | 2 | 开关打开后可用 |
| 4 | 验收 | 0b、3 | 否 |
| 5 | 切换版本：迁移并删除 Agent Team 与 `dispatch_workflows` | 4 | 是 |

**0a 的结论会改变第 2 阶段的结构**：如果 5 个子代理同时运行时主进程就超出预算，工蜂运行时必须移出主线程，内核要按跨线程设计。所以 0a 必须在第 2 阶段动工前完成。

## 阶段 0a：模拟模型与主进程压测

**目标**：用不花钱、可复现的方式测出「N 个子代理同时运行」时主进程的事件循环延迟，得出基线，决定是否需要结构性改造。

**代码入口**：

- `packages/ai/src/testing/scripted-language-model.ts`：现有按脚本输出的模型，事件在微任务里一次性吐出。
- `packages/runtime-subagents/src/subagent-dispatcher.ts`：现有调度器（默认并发 3）。
- `apps/desktop/src/main/app-monitor/`：已有的运行时监控可参考。

**交付**：

1. 在脚本模型上扩展时间节奏：按设定的速度逐字输出文本，在脚本指定的位置发起工具调用（读文件、改文件、跑命令），工具真实执行。只用于测试与压测，不进入产品的模型列表。
2. 一个不开界面的压测入口（脚本或测试命令），在主进程等价的 Node 环境里同时跑 1、3、5、8 个子代理，用 `perf_hooks.monitorEventLoopDelay` 记录 p50 / p99 / 最大值，并记录 CPU 与内存。
3. 基线结果写入 `docs/swarm/perf-baseline.md`：环境、参数、每档数字、结论。

**验收**：

- 压测可重复运行，同一台机器两次结果 p99 相差不超过 20%。
- 基线文档给出明确结论：5 个是否满足 p99 ≤ 50ms。
- **决策关口**：不满足时，停下来与用户讨论结构性改造（工蜂运行时移出主线程），确认后再开始第 2 阶段。

## 阶段 0b：已知性能热点

**目标**：消除第一轮分析发现的、不论压测结果都该改的热点。现有工作流功能直接受益。

| 热点 | 代码入口 | 要求 |
|---|---|---|
| 子会话记录每次全量刷新 | 主进程 `apps/desktop/src/main/ipc/session.ts` 的 `VIEWER_SUBSCRIBE`；读取端 `packages/runtime-node/src/conversation/file-conversation-session-services.ts` 的 `FileConversationRuntimeSessionFileHistoryReader`（每次追加后重新投影整份历史）；渲染端 `apps/desktop/src/renderer/domains/activity-panel/hooks/useWorkflowTabPanelModel.ts`（每次 `fullHistoryToChat` 整份转换） | 只推送新增的记录，渲染端只转换新增部分；发送字节数不随记录长度增长 |
| 主进程同步文件读写 | 同上读取端的 `statSync` / `readFileSync` / `readSync` | 热路径改为异步 |
| 渲染进程全局大 Map | `apps/desktop/src/renderer/shared/store/subagents-atoms.ts` 的 `subagentsBySessionAtom` | 按会话拆分订阅，一个会话的更新不让其他会话的组件重渲染；更新按帧合并 |
| 每次模型调用都对整份上下文估算 token、做缓存诊断（0a profile 中最大的两项，见 [perf-baseline.md](perf-baseline.md#瓶颈在哪)） | `packages/coding-agent/src/compaction/token-policy.ts`、`packages/runtime-core/src/context-composition/`、`packages/ai/src/protocol/prompt-cache-diagnostics.ts` | 第 2 阶段压测仍显著时改为按消息缓存的增量计算；工蜂只拿简报后先复测再决定 |
| 子代理复制整份父会话历史 | `packages/coding-agent/src/composition/subagent/runtime.ts` 的 `shouldForkParentContext` 与工作流类型 `contextPolicy: { mode: "full" }` | 不在本阶段改工作流行为；第 2 阶段的工蜂一律只拿简报 |

**验收**：

- 每个热点都有测试证明改动后的行为（例如增量推送的条数与字节数）。
- 用 0a 的压测对比改动前后，在 `perf-baseline.md` 追加一节。

## 阶段 0c：工作副本与落地协议

**目标**：实现与模型无关的工作副本服务：开出、同步、合回、撤销、快照、丢弃，覆盖 git 与非 git 两种目录。

**代码入口**：

- `apps/desktop/src/main/worktrees/`：现有会话 worktree 服务（ADR-0172）。可复用：开出时带入未提交改动（`worktree-handoff.ts`）、逐文件 `git merge-file` 合回（`worktree-service.ts`）、撤销（`worktree-apply-undo.ts`）、删除前快照（`worktree-snapshots.ts`）。
- `packages/coding-agent/src/composition/contracts/subagent.ts` 的 `CodingAgentSubagentWorkspacePort`，以及 `packages/coding-agent/src/composition/subagent/session-assembly.ts` 的 `acquireWorkspaceLease`：桌面端目前没有提供这个 port，工作流类型声明了隔离却总是共享。
- `apps/desktop/src/main/runtimes/`：Vetta 托管的 git，`git merge-file` 在非 git 目录也能用。

**交付**：

1. 工作副本服务，按核心模型「工作副本的实现」表格选择实现：git worktree / 廉价克隆（macOS `cp -c`，Linux `cp --reflink=always`；Node 的 `COPYFILE_FICLONE` 在 macOS 上不会真克隆，不要用）/ 不能克隆时返回「改用写入声明」。
2. 落地协议：先同步、再合回、串行、可撤销；文本三方合并，二进制冲突；同步冲突留在副本里；两步之间用户改了同一文件时返回重试。
3. 丢弃：存快照后删除；从快照恢复为未提交改动。
4. 在桌面端实现 `CodingAgentSubagentWorkspacePort`，让声明了隔离的子代理类型真正拿到工作副本。

**验收**：

- 测试覆盖：git 与非 git 各自的开出、同步无冲突、同步有冲突、合回、两步之间被用户修改、二进制冲突、撤销、丢弃后恢复。
- 协调者目录在任何测试路径下都不出现冲突标记。
- 不能克隆的目录明确返回「改用写入声明」，不静默退回共享。

## 阶段 1：从 Agent Team 抽出可复用部分

**目标**：把 Swarm 需要、而目前只存在于 Agent Team 里的东西抽成与产品形态无关的模块。Agent Team 改为调用抽出的模块，**行为不变**，现有 Team 测试保持通过。本阶段是纯重构，提交时与任何新功能分开。

| 抽出什么 | 现在在哪 | 说明 |
|---|---|---|
| 投递意图与回声切断 | `apps/desktop/src/main/agent-teams/team-message-control-service.ts` | ADR-0141 的规则：处理一项工作时，对触发者的 `question` 降级为 `inform` |
| 持久化通知与补投 | `apps/desktop/src/main/agent-teams/team-notification-journal.ts` | ADR-0125 第 4 条：先持久化意图再执行，按 id 去重 |
| 重试预算 | `packages/agent-team/src/task-recovery.ts` | ADR-0125 第 2、3 条：持久化预算、按版本领取 |
| 智能体档案存储 | 档案存在 `AgentTeamDocument` 里；读取方 `apps/desktop/src/main/conversations/session-agent-profile.ts`、`apps/desktop/src/main/scheduler/task-executor.ts`；能力换算在 `apps/desktop/src/main/agent-teams/agent-ability-overrides.ts`、`agent-blueprint-registry.ts` | 拆成独立存储与模块，普通会话绑定智能体、定时任务、以及之后的工蜂都从这里读 |

不抽：等待图与同步等待（`team-member-scheduler.ts`、`team-task-waiter.ts`）。蜂群没有同步等待工具，不需要。

**验收**：现有 Team 相关测试全部通过；抽出的模块有独立测试；普通会话绑定智能体、定时任务行为不变。

## 阶段 2：Swarm 内核与界面

**目标**：在实验开关 `experimental.swarm` 后面实现核心模型与合同的全部内容（外部 agent 相关能力除外）。

### 运行时（`packages/runtime-subagents`、`packages/coding-agent`）

- 调度器新增非终态 `standby`（带等待原因），见 [contracts.md 状态对照](contracts.md#状态对照)；`standby` 不占名额，可释放句柄、唤醒时重开；恢复逻辑（`recovery.ts`）对蜂群工蜂不再把运行中的标为终态，而是转为待命并标记「这一轮没做完」。
- 三种工蜂类型（`general` / `readonly` / `verifier`）的 profile，参照 `packages/coding-agent/src/composition/subagent/profiles.ts`；上下文一律只拿简报；工具按合同裁剪（无 `ask_user_question`、无派代理、记忆只读）。
- 留言板、投递、工作项、回复自动回送、回声切断、名册附加、4K 截断、卡住检测、两个上限，复用第 1 阶段抽出的模块。
- 协调者工具与工蜂工具（`swarm_spawn`、`swarm_land`、`swarm_remove`、`swarm_end`、`board_post`、`board_read`、`swarm_claim`），注册方式参照 `packages/coding-agent/src/composition/subagent/tool-registrations.ts`。
- 协调者身份由「是否存在未退役工蜂」推导；写能力闸门复用 Plan 模式（`packages/coding-agent/src/features/plan-mode/` 的工具面闸门与执行闸门，以及只读命令白名单 `plan-mode-command-policy.ts`），不要另写一份只读判定。
- 蜂群运行期间对协调者隐藏 `spawn_agent`、`dispatch_workflows`；开关打开时对所有会话隐藏 `dispatch_workflows`。
- 持久化按 [contracts.md 持久化](contracts.md#持久化)，写法参照 `packages/coding-agent/src/composition/subagent/state-persistence.ts`。
- 暂停（停止、重启、花费暂停线）、恢复、结束流程；模型请求失败的重试预算。
- 用户私下指示：投递给工蜂（工作中则走 steer），并给协调者发不唤醒的告知。
- 场景限制：只在 `conversation` / `project` 场景开放（参照 `packages/coding-agent/src/profiles/contracts.ts` 的 `shouldEnableCodingAgentSubagents`）。
- 共享资源：浏览器持久配置按整轮占用；记忆与知识库写入对工蜂不可用。

### 桌面主进程（`apps/desktop/src/main`）

- 工作副本服务接入（0c）。
- 工蜂用量接入应用监控：`apps/desktop/src/main/app-monitor/app-monitor-service.ts` 的 `monitorRuntimeSession`，新增工蜂类别，并汇总到协调者会话。
- 设置项与实验开关（`apps/desktop/src/main/config/desktop-config-store.ts`）。

### 渲染进程与界面

- 按 [ui.md](ui.md) 实现：先把 [design/PixelBee.tsx](design/PixelBee.tsx) 与 [design/pixel-bee.css](design/pixel-bee.css) 移进 `packages/theme-ui`（像素数据不改），再做时间线蜂群卡片、活动面板「蜂群」标签（留言板 / 蜂巢两种视图）。工蜂回送给协调者的回复不渲染成消息；「`@工蜂` 回复」卡片。
- 活动面板其余部分：落地记录（撤销、恢复丢弃、「未核实」标记）、工蜂记录（复用 0b 的增量推送）、隔离提示。可参考现有 `apps/desktop/src/renderer/domains/activity-panel/components/WorkflowTabPanel.tsx` 的结构，但状态按会话拆分（0b）。
- 输入框 `@工蜂` 补全。
- 舞台：结束时处理未落地改动、重启后继续或结束、触及花费暂停线。
- 设置页：实验开关、两个上限、花费暂停线、危险参数列表。
- 手机端（`apps/mobile/client-apple`、`apps/mobile/client-android`）：简化蜂群卡片只读 + 停止；需要决定的舞台提示到电脑上处理。手机端规则见 `CLAUDE.md` 第七节。

**验收**：

- 每条不变量有测试。
- 用 0a 的模拟模型跑端到端测试：派 3 个工蜂、互相 `question`、自动回送、落地、冲突、移除并丢弃、停止与恢复、重启后继续、结束时处理未落地改动。
- 开关关闭时，现有行为（包括 `dispatch_workflows`）完全不变。
- 压测：5 个工蜂满足主进程预算；16 个工蜂同时工作且蜂巢视图打开时满足渲染进程预算；把结果追加到 `perf-baseline.md`。渲染进程帧率需用户授权后用 dev 实例配合 CDP 测量（`VETTA_DEBUG_CDP_PORT`）。

## 阶段 3：外部 agent 所需的通用能力

**目标**：让工蜂能按技能稳定地调用外部 CLI。核心代码中不得出现任何外部 agent 的名字或参数（不变量 8；危险参数列表是用户可改的设置，不算）。

| 能力 | 代码入口 | 要求 |
|---|---|---|
| 后台命令结束唤醒工蜂 | `packages/runtime-tools/src/coding/host/background-command-service.ts` 的 `subscribeNotifications`；普通会话已在 `packages/coding-agent/src/execution/session/runtime.ts` 订阅 | 核实对工蜂子会话同样生效；运行期间工蜂状态为「等待中」 |
| 结束进程树 | `packages/runtime-node/src/coding/shared/background-command-lifecycle.ts`（按进程组跟踪） | 工蜂中断、暂停、退役时结束它启动的全部进程，包括外部 CLI 再启动的子进程；用测试证明 |
| 长时间运行提醒 | 卡住检测 | 后台命令超过 30 分钟给协调者发告知 |
| 危险参数拦截 | 命令工具执行前 | 仅完全访问模式；命中设置里的参数列表即拒绝并提示切换沙箱 |
| 沙箱内的外部 CLI | `packages/coding-agent/src/composition/swarm/swarm-tool-text.ts`、`worker-profiles.ts` | 不放宽整个会话、不加「允许网络」开关；沙箱模式下协调者与工蜂的提示词里加一段通用说明：需要网络的命令用 `sandbox_permissions: "network"` 申请，需要系统凭据的用 `"unsandboxed"` 申请（ADR-0185），由用户审批，被拒就停下；工蜂的申请显示在协调者会话里；措辞不点名外部 agent |

**交付**：示例技能放在 `docs/swarm/examples/`（不随应用内置），至少覆盖一个外部 CLI 的「后台调用 → 记下会话 id → 续接 → 读 diff 核对 → 回复」流程。

**验收**：沙箱模式下协调者与工蜂被告知按单条命令申请提权；工蜂的申请出现在协调者会话的权限抽屉并注明工蜂，拒绝后命令不运行；沙箱模式下真实 CLI 经「不经沙盒」申请、完全访问模式下直接跑通示例技能；中断时进程树全部结束；完全访问模式下危险参数被拒绝。

## 阶段 4：验收

在蜂群上复现现有团队场景，并覆盖核心模型的关键路径。全部通过前不进入第 5 阶段。

| 场景 | 通过标准 |
|---|---|
| 开发任务（原预设团队 `dev-team` 的场景） | 拆分、并行实现、核实、落地，结果与团队方式相当 |
| 规划任务（原预设团队 `planning-team` 的场景） | 调研、汇总、交叉审查 |
| 非 git 目录的文档任务 | 克隆副本或写入声明下完成，落地无冲突标记 |
| 两个工蜂改同一文件 | 后落地的在自己副本里解决冲突 |
| 停止后恢复、应用重启后继续 | 无改动丢失，无自动续跑 |
| 用户私下指示工蜂 | 协调者收到告知，计划不分叉 |
| 外部 CLI 技能 | 等待中状态正确，卡住检测不误报 |
| 花费暂停线 | 达线暂停，发消息继续 |
| 性能 | 5 个工蜂满足主进程与渲染进程预算 |
| 用量 | 工蜂花费计入协调者会话与用量页 |

## 阶段 5：切换版本

**目标**：一个版本内彻底切换，不留只读通道、不设废弃期。蜂群在同一版本转正：`experimental.swarm` 默认开启，只对之后新建的桌面 `conversation` / `project` 会话生效，用户仍可在设置里关闭，已经关掉的保持关闭。

### 升级时的一次性迁移

1. **团队会话转普通会话**：团队群聊本就是普通会话文件（ADR-0103），普通会话打不开它只因会话归属目录登记了团队所有（`apps/desktop/src/main/conversations/desktop-conversation-service.ts` 拒绝「Session is managed by Agent Team」）。解除登记后，它作为普通会话出现在侧栏，标题前加「[团队]」，可以打开并以普通对话方式继续。
2. **成员执行记录移入归档**：移到 `~/.vetta/archive/agent-team/<团队会话>/`。只移动不删除；归属目录删除后若留在原地会全部出现在侧栏。
3. **用户的团队转技能**：每个团队生成一个技能文件，内容包括成员角色与人设（档案随 ADR-0186 删除，人设直接写进技能）、成员任务书（ADR-0109）、负责人流程说明；原团队配置文件移入归档。
4. **做到一半的团队任务**：不续跑，按已停止处理。
5. **完成提示**：一次性告诉用户「N 个团队已转为技能，M 个团队会话已转为普通会话」，并给出归档位置。

要求：

- 迁移可重复执行，跑过后再跑没有任何效果；保留数个版本以覆盖跳版本升级，之后删除。迁移模块是唯一保留的 Team 相关代码。
- 用真实旧数据测试：各种团队配置、进行中的任务、旧版 sidecar 格式（ADR-0105、`apps/desktop/src/main/agent-teams/team-legacy-session-migration.ts`）。
- 降级到旧版本时团队数据已被挪走；归档中完整保留，但旧版本不会自动找回。在发布说明的「升级注意」里写明。

### 同一版本删除

删除前逐项核实没有别的功能依赖；智能体档案相关代码已在第 1 阶段移走，不在本表范围内，随后在同一版本按 ADR-0186 整体删除（见下文「智能体档案」）。

| 范围 | 位置 |
|---|---|
| Team 领域包 | `packages/agent-team` |
| Team 主进程 | `apps/desktop/src/main/agent-teams/`（智能体档案部分已在第 1 阶段移出） |
| Team IPC 与 preload | `apps/desktop/src/main/ipc/agent-teams.ts`、`apps/desktop/src/preload/apis/agent-teams.ts` |
| 会话归属目录 | `apps/desktop/src/main/conversations/conversation-ownership-catalog.ts`、`conversation-ownership-guard.ts`、`team-sidebar-conversation-projection.ts` 及其调用点 |
| Team 渲染端 | `apps/desktop/src/renderer/domains/agent-teams/`（智能体配置界面当时保留，随后按 ADR-0186 一并删除）、`apps/desktop/src/renderer/domains/conversation/connectors/team/`、`apps/desktop/src/renderer/shared/agent-teams/`，以及侧栏、新会话页中的团队入口 |
| 插件清单 `agent.teams` | `packages/plugins/plugin-sdk/src/manifest-schema.ts`、`manifest.ts` 的团队字段、类型与校验；内置插件 `packages/plugins/presets/preset-agent` 改为附带技能（之后按 ADR-0187 整个删除） |
| `dispatch_workflows` 与工作流类型 | `packages/coding-agent/src/composition/subagent/tools/dispatch-workflows/`、`profiles.ts` 的工作流类型、`todo-progress-projection.ts`；渲染端 `WorkflowTabPanel.tsx`、`useWorkflowTabPanelModel.ts`、`WorkflowFooterItems.tsx`、`workflow-status.ts`、`packages/theme-ui/src/activity/WorkflowTabPanelView.tsx`、`packages/theme-ui/src/chat/WorkflowFooterItemsView.tsx`。`packages/theme-ui/src/flowing/` 下的 Workflow 视图先确认是否属于这一功能 |

### 智能体档案（ADR-0186）

同一版本删除智能体档案：角色交给技能与蜂后，不再有预设人设。

1. **迁移**（与团队迁移同一入口、先于它执行）：自建档案转成 `~/.vetta/skills/agent-<名字>/` 技能；插件档案不迁移；绑定自建档案的定时任务在提示词开头加上 `@skill:<技能名>`，其余绑定去掉；`profiles.json` 与头像目录移入 `~/.vetta/archive/agent-profiles/`；有用户数据变化时提示一次。
2. **删除**：主进程 `apps/desktop/src/main/agent-profiles/`、IPC 与 preload `agentProfiles`、`/agents` 页面与侧栏入口（`/agents`、`/agent-teams` 重定向到 `/abilities`）、新会话的「切换智能体」、定时任务的智能体字段、`swarm_spawn` 的 `agentProfile`、插件清单的 `agent.agents`；`preset-agent` 只保留两个协作技能（之后按 ADR-0187 整个删除），`vetta-ui-design` 删除设计师声明。

**交付**：一篇新 ADR，取代 ADR-0044、0099、0103 的团队部分、0105、0106、0109、0111、0115、0119 的团队部分、0125、0141 中被 Swarm 改变的决定；发布说明写明用户可见变化与升级注意。

**验收**：迁移测试通过；删除后全量检查与测试通过；侧栏不出现成员执行记录；旧团队会话能以普通会话打开。
