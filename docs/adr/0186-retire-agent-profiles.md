---
status: accepted
---

# 删除智能体档案，角色交给技能与蜂后

## 背景

智能体档案（agent profile）是一份预设人设：名字、头像、@handle、提示词，外加勾选的技能、MCP 与插件。它有自己的页面（`/agents`），可以绑定到新会话、定时任务，也可以在 `swarm_spawn` 里让工蜂引用。档案有两个来源：插件清单的 `agent.agents`（`preset-agent` 的主控、开发员、检索员、审计员、业务员，`vetta-ui-design` 的设计师），以及用户自建。

ADR-0184 删 Agent Team 时保留了档案，理由是普通会话和定时任务还在用。之后 Vetta 的方向定为完全动态、不做预设：一次任务需要什么角色，由蜂后（蜂群协调者）在简报里现场写明，需要领域知识时让工蜂使用某个技能。档案于是变成与技能重叠的第二套预设系统：人设可以写在技能里，能力白名单在蜂群里由工蜂类型决定。两套并存要维护存储、页面、IPC、插件 schema 和多个绑定点，用户还要分清「用哪个智能体」和「用哪个技能」。

## 决定

与 ADR-0184 相同，一个版本内删干净：不留只读通道，不设废弃期。

### 1. 升级时一次性迁移

迁移在 `apps/desktop/src/main/agent-team-retirement/agent-profile-retirement.ts`，与团队退役共用启动入口，先于团队退役执行：已发布版本的档案存在 `agent-teams/` 配置树里，团队退役会把那棵树整体归档。会话列表与打开会话照旧等它完成。

1. **自建档案转技能**，写进 `~/.vetta/skills/agent-<名字>/SKILL.md`，名字规则与团队转技能相同（ASCII 词拼成 slug，没有 ASCII 词时用 id 摘要，显示名留作 `alias`，同名已存在时加序号，不覆盖）。正文写档案的描述与人设；没写过提示词的档案写入它所基于的内置预设人设（迁移里留了一份冻结副本，插件已不再提供）；基于设计师的档案改为指向 `vetta-ui-design` 技能。勾选过的技能、MCP 与插件写成正文说明：技能不能限制能力，只能建议优先使用。
2. **插件与宿主铺下的档案不迁移**，随插件声明一起消失。宿主早年随包铺下的装机档案（固定 id）同样视为非用户档案。团队专属副本不迁移，它的人设已经随团队技能写进正文。
3. **定时任务**：绑定了已转换档案的，提示词开头加上 `@skill:<技能名> `（与任务表单里选技能写入的行内引用相同，表单显示为技能胶囊）；绑定插件档案或已删除档案的，直接解绑。两种情况都不在任务上留 `agentProfileId` 字段。改写经调度器自己的串行写入口进行，不会与正在执行的任务互相覆盖。
4. **以智能体身份开过的会话**照常打开、继续对话，按普通会话运行。会话目录旁的 `agent-bindings.json` 不再有人读取，迁移不去逐个项目寻找它们。
5. **归档**：`agent-profiles/profiles.json` 与 `agent-avatars/` 移入 `~/.vetta/archive/agent-profiles/`，只移动不删除，之后不再读取。归档里的 `retirement.json` 记下转换数量；转换了自建档案或改写了定时任务时，渲染进程启动后提示一次，可打开归档。只有插件档案的用户不提示。

档案来源与旧 store 一致：`profiles.json` 存在时以它为准，否则读 `agent-teams/` 配置树里的库档案。每一步按磁盘现状推导：技能按 frontmatter 里的 `converted-from-agent-profile` 认出自己写过的那份，改写过的任务已没有绑定字段，`profiles.json` 最后归档，报告写过就不再从配置树重读。中途崩溃后再跑收敛到同一结果，跑完再跑没有效果。`profiles.json` 读不懂时不转换、照样归档。

团队转成的技能一并调整：成员人设一律写进技能正文，不再写「派出时传 `agentProfile: <id>`」。

### 2. 同一版本删除

- 主进程 `apps/desktop/src/main/agent-profiles/`（档案 store、blueprint 注册表、插件预设同步、头像存储），IPC `vetta:agent-profiles:*` 与 preload `agentProfiles`。
- 渲染端 `/agents` 页面（智能体中心、档案编辑器）、侧栏「智能体」入口、新会话页的「切换智能体」、会话里按绑定档案显示的头像与昵称、定时任务与审批卡片里的智能体字段。
- 会话绑定 `session-agent-binding-store.ts` 与创建会话时的档案解析；桌面会话配置不再有 `agentProfileId`、`agentConfiguration`、`systemPromptVolatileAddon` 这几个只为档案服务的字段。
- 蜂群：`swarm_spawn` 删除 `workers[].agentProfile`，工蜂条目不再接受未知字段，旧写法直接报错而不是被悄悄忽略；宿主口删除 `resolveAgentProfile`；工蜂记录与内核状态不再有 `agentProfile`，旧记录里的该字段读取时丢弃。
- 插件清单的 `agent.agents`：从 SDK 的类型、schema 与校验中删除。`agent` 对象允许未知字段，旧插件写了也只被忽略。`agent.skillPaths` 与 `agent.skillPresentation` 是插件技能的发布与展示方式，保留。技能展示入口里的 `agentConfiguration`（档案编辑器的技能列表）已没有界面，但 `surfaces` 不接受未知键，删掉会让写了它的插件清单校验失败，所以键留在 schema 里，宿主不再读取。同时删除新会话上下文区的 `activateWhen.agents`、`PluginNewSessionContext.target` 与 `PluginNewSessionTarget`：只按智能体激活的上下文区被宿主跳过，不让插件激活失败。SDK 的这些删除记在 0.3.27；`vetta-plugin-cli init` 生成的 `AGENTS.md` 说明书不再提「贡献智能体」，版本戳升到 4。
- `@vetta-org/theme-ui`：删除 `AgentAvatarView` 与新会话欢迎区的 `identity`（`NewSessionHeroIdentity`、`NewSessionHeroAvatar`），记在 `[Unreleased]`。
- 内置插件：`preset-agent` 删除五个智能体声明、人设与头像，保留 `dev-team`、`planning-team` 两个技能（技能里不再提预设智能体），显示名改为「协作技能」，版本升到 0.3.0，插件 id 不变（后由 ADR-0187 整个删除）；`vetta-ui-design` 删除「设计师」声明与头像，`designer.md` 仍是插件代码注入设计原则的来源，保留，版本升到 0.8.0。

`/agents` 与旧的 `/agent-teams` 重定向到能力页（`/abilities`）：自建智能体转成的技能就在那里。

## 考虑过的其他做法

- **保留档案，只删页面**：绑定点、存储与插件 schema 都还在，两套预设系统的成本照付。
- **把档案转成插件或 MCP 配置**：档案的核心是人设，技能正是放人设与做法的地方；插件需要清单与构建，对一段提示词太重。
- **迁移时把能力白名单落成真实限制**：技能没有限制能力的机制，为此新增一套「技能级白名单」等于把档案换个名字留下。
- **逐个项目清理 `agent-bindings.json`**：要遍历所有项目的会话目录；文件无人读取，留着无害。
- **`swarm_spawn` 收到 `agentProfile` 时静默忽略**：蜂后会以为人设生效了，实际工蜂拿到的是普通简报。报错让它改为把角色写进简报。

## 后果

- 用户可见：智能体页与侧栏入口消失，新会话不能再选智能体；自建智能体出现在技能列表里，名字形如 `agent-<名字>`；绑定它的定时任务改为在提示词前引用该技能；升级后有自建智能体或被改写的定时任务时提示一次。旧的智能体会话按普通会话继续。
- **降级**：回到旧版本时 `profiles.json` 已在归档里，旧版本看到的是空的档案库（插件档案会被重新铺下）。发布说明的「升级注意」写明。
- 外置插件声明的 `agent.agents` 不再有效；基于外置插件人设、自己没写提示词的档案，转成的技能里没有人设，只有描述。
- 在开发版上已经由团队退役写出的技能，若含 `agentProfile: "<id>"` 字样，蜂后照做会被 `swarm_spawn` 拒绝，需要用户删掉那一行。

本 ADR 取代：ADR-0114（插件智能体预设）；ADR-0110 中只为智能体服务的部分；ADR-0184 第 2 节「智能体档案独立存储」以及其中「档案配置界面保留」「引用档案 id」的安排。
