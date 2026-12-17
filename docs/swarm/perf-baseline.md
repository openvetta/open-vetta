# Swarm 性能基线

> 阶段 0a 的产出（[implementation-plan.md](implementation-plan.md#阶段-0a模拟模型与主进程压测)）。之后每次性能相关的改动，都在文末追加一节对比。

## 结论

**决策关口通过，不需要结构性改造。** 在与桌面端主进程等价的 Node 环境里，8 个子代理并发时，事件循环延迟的 p99 最高 11.6ms（多出采样周期的部分，下同），离 50ms 的预算还有 4 倍以上的余量。第 2 阶段直接把内核建在现有调度器上，同时工作数的默认值 5、上限 8 保持不变。

这个结论只覆盖运行时本身。渲染进程、主进程向渲染进程推送的运行时事件、真实网络与 SSE 解析都不在测量范围内，见「没有覆盖的部分」。

## 怎么测的

- 入口：`packages/coding-agent/test/perf/subagent-concurrency.perf.test.ts`，默认跳过。
- 模型：`@vetta/ai/testing` 的 `createPacedAssistantStream`，按设定的速度逐块输出文本与工具调用。默认首个事件延迟 400ms，每秒 300 字符，每块 12 字符。
- 其余全部走生产代码：生产 Composition、真实的子代理调度器（并发上限设为子代理数）、真实的工具执行与会话持久化。
- 父会话一次调用 N 个 `spawn_agent`（general 类型）。每个子代理跑 6 轮：前 5 轮各输出 600 字符，然后依次读文件（400 行）、写文件（2KB）、执行 `ls -la`；第 6 轮输出 800 字符后结束。
- 每次模型调用都对整份上下文做一次 JSON 序列化，模拟真实 provider 构造请求体。
- 可选负载：
  - `VETTA_PERF_PARENT_CHARS`：父会话已有的历史长度。general 子代理会带上整份父会话历史。
  - `VETTA_PERF_VIEWERS=1`：每 80ms 检查一次所有子会话文件，有变化就整份重读、投影并序列化。这与 `apps/desktop/src/main/ipc/session.ts` 中查看器的做法相同，相当于用户打开了全部子代理的记录。
- 指标：用 `perf_hooks.monitorEventLoopDelay`（采样周期 10ms）记录从发出提示到全部子代理完成之间的事件循环延迟。它记录的是两次采样的实际间隔，包含采样周期本身，所以报告里减去了 10ms。另外记录 CPU 时间与堆内存。
- 正确性：每轮都校验子代理全部完成、工具错误数为 0、写出的文件数等于预期。下面所有轮次都满足。

运行方法：

```bash
# worktree 首次运行前，先构建 coding-agent 的依赖包
bunx turbo run build --filter='@vetta/coding-agent^...'
cd packages/coding-agent
VETTA_PERF=1 VETTA_PERF_COUNTS=5,8 VETTA_PERF_REPEATS=3 \
  VETTA_PERF_PARENT_CHARS=400000 VETTA_PERF_VIEWERS=1 \
  VETTA_PERF_OUT=/tmp/perf.json npx vitest run test/perf/subagent-concurrency.perf.test.ts
```

`VETTA_PERF_PROFILE_DIR` 会在计时区间内录制 CPU profile。开启 profile 时测到的数字不要用来报告。

## 数据（2026-12-17）

环境：Apple Silicon，12 核，64GB 内存，Node v22.23.5。同机还有其他会话在运行，测量期间 1 分钟平均负载在 6 到 20 之间。各场景按轮次交错执行，所以受到的背景干扰相同。

空闲基线（同一进程空跑 3 秒）：p50 1.1ms、p99 2.5ms、最大 9.9ms。

**规模（不带可选负载、不序列化请求体，每档 5 轮，取中位数）**

| 子代理数 | p99 | p99 范围 | 最大单次停顿 | 墙钟时间 | CPU |
|---|---|---|---|---|---|
| 1 | 4.6ms | 3.5–6.6 | 24ms | 27.7s | 0.7s |
| 3 | 5.9ms | 4.1–8.1 | 22ms | 28.4s | 1.2s |
| 5 | 4.5ms | 2.6–5.0 | 20ms | 29.0s | 1.5s |
| 8 | 4.9ms | 3.5–6.4 | 25ms | 29.9s | 2.1s |

**负载组合（序列化请求体，每档 3 轮，取中位数）**

| 场景 | 5 个 p99 | 8 个 p99 | 最大单次停顿（范围） | 8 个的 CPU |
|---|---|---|---|---|
| 基础 | 5.8ms | 4.3ms | 23–45ms | 2.6s |
| 父会话 40 万字符 | 11.6ms | 9.7ms | 31–51ms | 3.9s |
| 打开全部子代理记录 | 4.6ms | 6.1ms | 20–38ms | 3.0s |
| 两者叠加 | 10.3ms | 10.6ms | 28–65ms | 4.4s |

## 瓶颈在哪

- **墙钟时间由模型节奏决定**：从 1 个增加到 8 个子代理，墙钟时间只多了 2 秒，CPU 占用最高约为单核的 14%（4.4 秒 / 33 秒）。主进程远没有饱和。
- **CPU 花在哪**：对「两者叠加、8 个子代理」录了一次 profile。计时区间 33.1 秒，真正繁忙 4.2 秒，其中最大的两项都是每次模型调用前对整个上下文做的工作：
  - token 估算约 550ms：`coding-agent/src/compaction/token-policy.ts` 的 `estimateTextTokens`，以及 `runtime-core/src/context-composition` 的 `heuristic-token-estimator` 与 `report-builder`；
  - 提示词缓存诊断约 260ms：`ai/src/protocol/prompt-cache-diagnostics.ts` 的 `stableSerialize` 与 `fingerprintArrayPrefixes`。

  这两项都随上下文长度线性增长，所以父会话历史越大，p99 越高，40 万字符时约翻倍。工蜂只拿简报、不带父会话历史（核心模型已定），这部分开销会随之消失。它已列入 0b 的候选热点；如果第 2 阶段压测时仍然显著，再改为增量计算。

## 没有覆盖的部分

- **渲染进程**：帧率与长任务要用 dev 实例配合 CDP 测量，按规定需要用户授权，放在 0b 和第 2 阶段做。
- **主进程向渲染进程推送运行时事件**：压测只模拟了查看器的整份重发，没有模拟会话状态快照和工具事件的推送。
- **真实网络与 SSE 解析**：模拟模型不经过网络栈。每次请求的开销主要是构造请求体，压测已经模拟了这一项。
- **长会话**：每个子代理只跑 6 轮，会话文件只有十几 KB。真实子代理可能跑几十轮、读进大文件。查看器整份重读和每次调用的 token 估算都随会话长度线性增长，长会话的停顿会比这里大。0b 的增量推送就是为此做的。
