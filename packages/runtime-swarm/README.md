# Runtime Swarm

`@vetta/runtime-swarm` 放多代理协作里与产品形态、宿主无关的领域规则。Agent Team 现在调用它；Vetta Swarm 的内核（留言板、投递、工作项）之后也建在这里。设计见 [`docs/swarm/core-model.md`](../../docs/swarm/core-model.md)，抽出过程见 ADR-0182。

## 职责

- 投递意图与回声切断：处理一项工作时，对这项工作触发者的 `question` 按 `inform` 投递，同一帖子的其他收件人不受影响（ADR-0141）。
- 持久化通知与补投：先写下「要通知谁、通知什么」再执行，按 id 去重，接收方自己的记录就是回执；重启后从日志重新推导欠着的通知；停止期间不放出任何通知（ADR-0125 第 4、6 条）。存储由调用方通过 `NoticeLogPort` 注入。
- 重试预算：持久化的自动重试次数、按版本领取、同一次失败只计一次（ADR-0125 第 2、3 条）。

## 非职责

- 不读写文件、不认识 Conversation 记录格式；持久化由调用方通过端口提供。
- 不依赖 Electron、Coding Agent 或任何 `@vetta/*` 工作区包。
- 不生成模型可见的提示文本。
