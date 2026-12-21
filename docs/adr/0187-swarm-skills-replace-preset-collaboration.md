---
status: accepted
---

# 预设协作规则收敛为内置「蜂巢」加用户蜂巢技能，删除 preset-agent

## 背景

ADR-0184 删 Agent Team 时，内置插件 `preset-agent` 改为附带 `dev-team`、`planning-team` 两个技能，照原团队的角色与流程写；ADR-0186 删智能体档案后，这个插件只剩这两个技能。同期设计的蜂巢技能（[docs/swarm/swarm-skills.md](../swarm/swarm-skills.md)）给「怎么用蜂群做事」定了统一的形态：普通技能加一个 `metadata.vetta-swarm` 标记，只能由用户用 `/` 交给蜂后，Vetta 只内置一个通用的「蜂巢」。

两个预设技能与这个形态冲突：它们规定了固定的角色与流程，而派谁、派几只本该由蜂后现场决定；它们是插件技能，没有标记，模型可以自己选用，一次调用就是派一群工蜂。留着它们，就同时存在「插件里的协作预设」和「蜂巢技能」两套。

团队迁移（ADR-0184）写出的 `team-*` 技能也是协作打法，却以普通技能的身份留在用户目录里。

## 决定

### 1. 只内置「蜂巢」，删除 `preset-agent`

- 协作规则只有两种来源：应用自带、只读的「蜂巢」（`packages/skill-presets/swarm`），以及用户自己的蜂巢技能。
- `packages/plugins/presets/preset-agent` 整个删除，包括 `dev-team`、`planning-team`；`packages/plugins/tenants.json` 的两个 profile 去掉它，根 workspace 与 `bun.lock` 随之更新。
- 系统插件从安装包的 `system-plugins` 读取，从未拷进 `~/.vetta`（ADR-0024），升级后它随安装包一起消失，不需要卸载步骤。用户若停用过它，`system-plugin-prefs.json` 里留下的那条偏好不再对应任何插件，无人读取。开发环境的 staging 目录由 `build:presets` 按「已不在 presets 里」清掉。

### 2. 旧团队技能成为蜂巢技能

- 新的团队迁移直接写出带蜂巢标记（颜色按技能名取，与 `swarmSkillColorForName` 一致）和 `disable-model-invocation: true` 的 `team-*` 技能。
- 开发版上已经迁移过的，启动时在团队迁移之后补一次标记（`apps/desktop/src/main/agent-team-retirement/team-skill-swarm-marking.ts`）：
  - 只认迁移报告 `archive/agent-team/retirement.json` 里记下的技能名，且文件 frontmatter 仍带 `converted-from-agent-team` 的那份，不按 `team-` 前缀去改用户自己的技能；
  - 文件已删的跳过，不复活；已带标记的保持原样；正文不动；
  - 全部处理完写 `archive/agent-team/swarm-skills.json`，之后不再执行。中途失败不写记录，下次启动重来；用户把它转回普通技能后不会被再加上标记。
- 智能体档案转出的 `agent-*` 技能是人设，不是协作规则，不加标记。

### 3. 迁移写出的技能登记进技能清单

两次迁移都把技能直接写进 `~/.vetta/skills`，没有登记到 `skills-manifest.json`，而能力页只列清单里的用户技能，于是 `agent-*`、`team-*` 在能力页看不到，也不能启停、删除或在蜂巢技能组里编辑。启动时按两份迁移报告补登记为自建技能（`registerRetiredSkills`）：报告里有、文件仍带迁移标记、清单里还没有的才登记；已登记的不动。

### 4. 普通技能可以设为蜂巢技能

能力页里用户自建的普通技能，「更多」菜单有「设为蜂巢技能」：写入按名取色的标记与 `disable-model-invocation: true`，正文与其余 frontmatter 不动。内置、插件、市场与通用目录的技能没有这一项；插件技能不另开通道成为蜂巢技能。

## 考虑过的其他做法

- **保留 `dev-team`、`planning-team`，只加蜂巢标记**：标记能挡住模型自行选用，但固定的角色与流程仍与「蜂后现场决定」冲突，而且插件技能是只读的，用户改不了颜色和内容。
- **把两个预设挪进 `packages/skill-presets` 成为内置蜂巢技能**：内置的蜂巢技能会从一个变成三个，用户分不清该用哪个；它们能做的事「蜂巢」都覆盖。
- **按 `team-` 前缀给技能补标记**：会误改用户自己起的同前缀技能，也会把用户删掉后重建的同名技能当成迁移产物。
- **每次启动都按「带团队标记、没有蜂巢标记」补标记，不留记录**：用户转回普通技能后下次启动又被改回去。

## 后果

- 用户可见：能力页与 `/` 面板里不再有「协作技能」插件和 `dev-team`、`planning-team`；`/蜂巢` 是唯一的内置协作打法。旧团队转出的 `team-*` 技能出现在蜂巢技能组，带一只按名字取色的工蜂，只能用 `/` 调用；`agent-*` 技能出现在能力页「个人」分区的「我的技能」里。
- 以前用过 `/dev-team`、`/planning-team` 的，`/` 面板里不再有这两项；需要类似打法的，用 `/蜂巢` 或自己新建蜂巢技能。
- 外置插件仍可以通过 `agent.skillPaths` 提供多角色分工的普通技能；它们不会自动成为蜂巢技能。

本 ADR 取代：ADR-0184 中「内置插件 `preset-agent` 改为附带 `dev-team`、`planning-team` 两个技能」与 ADR-0186 中「`preset-agent` 保留两个技能、显示名改为协作技能」的安排。
