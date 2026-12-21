---
status: accepted
---

# 从 Agent Team 抽出可复用的协调规则与智能体档案

> **过渡安排已结束（[ADR-0184](./0184-retire-agent-team-and-dispatch-workflows.md)）**：档案已改存 `~/.vetta/agent-profiles/profiles.json`，不再经由 Agent Team 的配置文档；Agent Team 已删除。抽到 `@vetta/runtime-swarm` 的规则仍然有效。

Vetta Swarm（`docs/swarm/core-model.md`）要复用 Agent Team 里已经验证过的几条规则：对触发者的 `question` 降级为 `inform`（ADR-0141）、先持久化意图再通知（ADR-0125 第 4 条）、持久化的重试预算（ADR-0125 第 2、3 条）。它们原先写在 `apps/desktop/src/main/agent-teams/` 与 `packages/agent-team/` 里，和 Team 的记录格式、会话文档混在一起，Swarm 用不上。

智能体档案也有同样的问题。普通会话绑定智能体、定时任务、Team 成员都读档案，之后的工蜂也要读，但档案的读写都在 `AgentTeamStore` 里。切换版本删除 Agent Team 时，档案会被一起带走。

这一步是纯重构。Agent Team 的行为、磁盘格式与对外 IPC 都不变。

## 决定

### 新包 `@vetta/runtime-swarm`

与 `packages/runtime-subagents` 同级，只放与产品形态、宿主无关的领域规则，没有任何 `@vetta/*` 依赖，已加入 `check-package-boundaries.mjs` 的库前缀，禁止反向依赖 apps。第 2 阶段的留言板、投递与工作项也建在这里。

- `deliveryIntentFor(requested, recipient, work)`：成员处理一项工作时，对这项工作触发者（提问者，或正在整合其回复的成员）的 `question` 按 `inform` 投递，同一条消息的其他收件人不变。调用方只负责找出「这一轮在处理哪项工作」。
- `NotificationJournal`：通知日志的推导、按 id 去重、回执判断与停止闸门。存储经 `NoticeLogPort` 注入；接收方的回执与版本判断经 `receipts(scope)` 一次读出。每次查询都从日志重新推导，重启后天然补齐。
- 重试预算：`RetryBudget`、默认 2 次、上限 10、退避时长，以及 `claimRetry`。只有在调用方看到的版本上领取才算数，所以同一次失败触发的两次请求只消耗一次预算；用户或外部条件变化触发的领取把计数清零。

Agent Team 改为调用这些模块，旧实现删除：`packages/agent-team/src/task-recovery.ts` 整个删除（`TEAM_RECOVERY_EXHAUSTED` 移入 `collaboration.ts`），`TeamNotificationJournal` 只保留 Team 的记录格式、「哪些结果需要通知」与上下文渲染，`TeamMessageControlService` 只保留「找出当前工作项」。

同步等待与等待图（`team-member-scheduler.ts`、`team-task-waiter.ts`）不抽：蜂群没有同步等待工具。

### 桌面端 `agent-profiles/`

`apps/desktop/src/main/agent-profiles/` 拥有智能体档案：

- `AgentProfileStore`：档案的增删改与预览、蓝图列表，以及读取入口 `resolve(id)`。
- `resolveAgentProfile(profile)`：把档案折算成会话输入（人设提示词与能力白名单）。普通会话、定时任务（经会话服务）与 Team 成员都走它，原来三处各写一遍的折算合为一处。
- 蓝图注册表与能力换算从 `agent-teams/` 移入。

档案与 Team 定义在磁盘上仍是同一份配置文档：一个索引、一个 revision，Team 的档案副本与档案库存在一起。磁盘格式本阶段不动（第 5 阶段迁移），所以 `AgentProfileStore` 通过 `AgentConfigurationDocument` 读写，由 `AgentTeamStore` 的 `read` / `mutate` 实现，所有写入仍在同一个队列里串行。Team 成员的档案仍从 Team 已读出的文档快照里取，保证一次装配看到的档案与名册一致。

## 考虑过的其他做法

- **抽到 `packages/agent-team` 里原地共享**：Swarm 就得依赖一个会在切换版本中删除的包。
- **档案只做只读门面，写入留在 `AgentTeamStore`**：读取方确实改为走新模块，但档案的所有权仍在 Team 里，第 5 阶段删 Team 时还得再搬一次写入路径。
- **现在就把档案拆成独立文件**：要改磁盘格式并迁移存量数据，属于第 5 阶段，且与本阶段「纯重构」冲突。
- **通知核心直接读写会话文档**：Swarm 的记录类型与 Team 不同（`swarm_*_v1`），核心认识记录格式就无法复用。

## 后果

- Agent Team 的测试全部照旧通过，抽出的模块有独立测试（`packages/runtime-swarm/test/`、`agent-profiles/agent-profile-store.test.ts`）。
- 渲染进程的 Team 设置页改为从 `@vetta/runtime-swarm` 取默认重试次数与上限校验；`packages/agent-team` 不再导出 `DEFAULT_TEAM_AUTOMATIC_RETRIES`、`isTeamRetryLimit` 等旧名字。
- `agent-profiles` 暂时依赖 `agent-teams/agent-team-store.ts` 提供的配置文档。第 5 阶段迁移磁盘格式时，把这份文档的读写搬进 `agent-profiles`，Team 部分随 Agent Team 一起删除。
- 档案删除仍会级联修改引用它的 Team，这段逻辑随 Team 一起在第 5 阶段删除。
