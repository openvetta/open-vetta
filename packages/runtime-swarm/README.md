# Runtime Swarm

`@vetta/runtime-swarm` 放多代理协作里与产品形态、宿主无关的领域规则。Agent Team 现在调用它；Vetta Swarm 的内核（留言板、投递、工作项）之后也建在这里。设计见 [`docs/swarm/core-model.md`](../../docs/swarm/core-model.md)，抽出过程见 ADR-0182。

## 职责

- 投递意图与回声切断：处理一项工作时，对这项工作触发者的 `question` 按 `inform` 投递，同一帖子的其他收件人不受影响（ADR-0141）。
- 重试预算：持久化的自动重试次数、按版本领取、同一次失败只计一次（ADR-0125 第 2、3 条）。

## 非职责

- 不读写文件、不认识 Conversation 记录格式；持久化由调用方通过端口提供。
- 不依赖 Electron、Coding Agent 或任何 `@vetta/*` 工作区包。
- 不生成模型可见的提示文本。
