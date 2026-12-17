---
status: accepted
---

# 只读会话查看器按变化推送历史

## 背景

工作流标签卡和只读会话页通过「查看器」跟随一个会话文件：不取写锁，只读别的进程或别的所有者正在写的会话（最早用于 IM 会话，见 ADR-0004）。原来的做法是：会话文件每写一次，主进程同步读文件、把整份文档重新投影成历史、经 IPC 发出整份历史；渲染进程收到后用 `fullHistoryToChat` 把整份历史重新转换成对话。四步都随记录长度线性增长，而且全部压在主进程和渲染进程的主线程上。

Swarm 会让多个子代理同时运行，用户同时打开它们的记录，这条路径的开销按「子代理数 × 记录长度 × 写入次数」放大（见 `docs/swarm/perf-baseline.md`）。另外，读取器的缓存只有 4 份，打开 5 个以上的记录时互相挤出，每次都退回整份解析。

渲染进程还有一处同类问题：所有会话的子代理状态挤在一个 `Map` atom 里，任何一个会话的快照都会让所有读子代理状态的组件重渲染。

## 决策

**历史变化的表达。** 新增 `HistoryPatch { start, entries }`（`@vetta/runtime-core/conversation`）：保留前 `start` 条，其后全部换成 `entries`。整份快照是 `start` 为 0；追加时 `start` 等于已有条数；投影改写了已有尾部（切换分支、编辑消息、删除消息）时，`start` 落在改写开始的位置。一种形状覆盖追加与改写，接收方不需要区分。

**按引用求变化。** `projectConversationHistory(document, previous)` 复用两次投影共同分支前缀上已投影的条目对象，只投影其后的节点；`diffHistory(previous, next)` 按引用找第一个不同的位置。复用只在两种条件同时成立时发生：文档只是在上次之后追加，且新增的用户消息都落在新分支未复用的部分。用户消息带「同一位置有几个版本」的分支信息，取决于整份文档的用户消息；满足这两条时新消息都是复用部分的后代，不会改变其中任何一条的版本数。其他情况整份重投影，按引用比较退化为整份替换，结果仍然正确。

**读取改为异步。** `RuntimeSessionFileHistoryReader.canRead/read` 与 `SessionFacade.readSessionHistoryFromFile` 返回 Promise。原生格式读取器用 `fs/promises`，同一路径的并发读取共用一次，缓存默认 16 份。旧格式读取器的格式探测改用异步首行读取；旧格式文件不再增长，整读仍沿用宿主的同步接口。

**查看器协议。** `vetta:session:viewer-subscribe` 的返回值带上整份历史作为初始变化，之后 `viewer-event` 只发 `HistoryPatch`。主进程逻辑在 `main/conversations/session-history-viewer.ts`：先监听再读，读取串行，关闭后不再读取也不再推送。`viewer-open` 保留为一次性读取。

**渲染端增量转换。** `fullHistoryToChat` 拆成可逐条推入的折叠（`createHistoryChatFold`），结尾收尾做在副本上，折叠状态可以接着推入。`createHistoryChatProjector` 累积 `HistoryPatch`：追加时只折叠新增条目，尾部改写时从头重折；输出是快照，没变的消息和回复里没变的块沿用上一次的对象。工作流标签卡与只读会话页通过 `useSessionHistoryViewer` 使用它。

**子代理状态按会话拆分。** 每个会话一个 atom（`subagentsForSessionAtom`）；`useSessionSubagents` 读一个会话，`useSubagentsBySession` 读团队工作区的几个会话。扩展快照经 `createSubagentsPublisher` 写入，同一帧内同一会话只保留最后一份，下一帧一起写入 store。删除 `subagentsBySessionAtom`。

## 备选方案

- **主进程按 JSON 比较求变化。** 不要求读取器复用对象，但每次都要序列化整份历史来比较，省掉了 IPC 却没省掉主进程的开销。
- **只支持追加，尾部改写时让渲染端重新订阅。** 协议更简单，但切换分支、编辑、删除消息都会让界面闪一次空白，而且要多一条重新订阅的路径。
- **让 `fullHistoryToChat` 每次只处理新增条目、把已转换的对象原地更新。** 转换器会原地改写回复（工具结果回填、计时补写），React 依赖对象身份跳过重渲染，原地改写会让界面不刷新；所以输出必须是快照，未变的部分沿用旧对象。
- **子代理状态用 jotai 的 `atomFamily`。** 效果相同，但该工具在当前版本已不推荐使用，自己维护一个按会话的 atom 表只要几行。

## 后果

- 打开子代理记录后，每次写入推送的字节数只取决于新增内容，不随记录长度增长；主进程不再在查看器路径上同步读文件。压测数字见 `docs/swarm/perf-baseline.md` 末尾一节。
- `RuntimeSessionFileHistoryReader` 是公开合同，异步化影响所有实现与调用方：桌面端远程镜像、会话搜索 worker、`runtime-desktop` 的旧格式适配都已迁移。仓库外若有实现需要改成返回 Promise。
- 读取器复用历史条目对象，调用方不能修改读到的历史条目。
- 渲染端的增量转换与整份转换走同一个折叠，等价性由逐条推入后与整份转换逐项相等的测试保证。尾部改写时仍是整份重折，很少发生。
- 子代理快照最多晚一帧显示；窗口隐藏时 `requestAnimationFrame` 不触发，快照在窗口重新可见时一起写入。
- 按会话的子代理 atom 表只增不减，每个会话一项，随应用生命周期增长。
