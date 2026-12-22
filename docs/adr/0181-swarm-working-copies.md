---
status: accepted
---

# 蜂群工蜂在工作副本里写文件，由协调者落地

## 背景

Vetta Swarm（`docs/swarm/core-model.md`「工作区隔离」）让多个会写文件的工蜂并行干活。它们共用协调者的目录时，改动会互相覆盖，测试也会读到别人写了一半的文件。核心模型定下的做法是：每个写文件的工蜂有自己的工作副本，改动只能由协调者合回协调者目录；目录开不出副本时退回写入声明。

此前已有两块相关代码，都不能直接拿来用：

- `apps/desktop/src/main/worktrees/`（ADR-0172）给会话开 worktree，合回时把冲突标记写进项目目录，只合回仓库的主检出，状态记在桌面端的全局 JSON 里，git 写死用系统的 `git`。
- 子代理合同里早有 `CodingAgentSubagentWorkspacePort`，但桌面端没有提供实现，声明了隔离的子代理类型总是退回共享。

本 ADR 只记录阶段 0c：与模型无关的服务和子代理接线。工具（`swarm_land`、`swarm_remove`、`swarm_claim`）在第 2 阶段接。

## 决策

### 位置

核心逻辑放在 `packages/runtime-node/src/working-copy/`，从 `@vetta/runtime-node/working-copy` 导出，与 Electron 无关，git 可执行文件路径由宿主注入，在 Node 测试里直接用真实临时目录和真实 git 跑。桌面端只做接线：`apps/desktop/src/main/working-copies/` 建进程内唯一的服务（副本放在 `~/.vetta/swarm/working-copies/`，git 取运行时管理器给出的托管或系统 git），并实现子代理工作区端口。

### 副本怎么开

由目录的客观条件决定，模型不参与：

| 条件 | 副本 | 基准 |
|---|---|---|
| git 仓库，且有提交 | 分离 HEAD 的 `git worktree`：`worktree add --no-checkout`，再 `read-tree -u --reset` 到协调者检出的快照树、`reset -q`。协调者的未提交与未跟踪改动在副本里仍是未提交改动 | 树对象，由 `refs/vetta/swarm/<id>/base` 保活 |
| 非 git，且能廉价克隆 | macOS `cp -c -R -p`，Linux `cp --reflink=always -R -p` | 另一份克隆 |
| 其他 | 不开副本，返回 `use-claims` 及原因 | 无 |

「能廉价克隆」在 macOS 上要求副本根目录与源目录在同一个卷上，且该卷是 APFS（查 `mount`），因为 `cp -c` 克隆失败时会悄悄退回整份复制。Linux 的 `--reflink=always` 克隆不了会直接报错，报错即退回声明。Windows 一律退回声明。不用 Node 的 `COPYFILE_FICLONE`，它在 macOS 上不真克隆。

`use-claims` 的原因有四种：`no-cheap-clone`、`git-unavailable`、`unborn-repository`、`copies-inside-directory`（副本根目录在被复制的目录里，比如在主目录上开蜂群）。服务从不静默共享。

### 落地协议

两种副本共用一套协议。后端只需提供「冻结协调者 / 冻结副本」「两个冻结状态之间变了哪些文件」「读某个冻结状态里的文件」「换基准」：git 冻结是 `git add -A` 到临时索引后的 `write-tree`（沿用 ADR-0172 复制索引保留 stat 缓存的做法），克隆冻结是把目录和基准各遍历一遍，只存下有差异的文件（先比大小、修改时间与可执行位，不同才读内容），换基准时就地写进基准。

1. **同步**：冻结协调者 C 与副本 W。对每个 C 相对基准 B 变了的文件：副本没改就写入 C 的版本；两边改得一样就跳过；都是文本就 `git merge-file -p -L working-copy -L base -L coordinator`（不需要仓库）把结果写进副本，有冲突则留下标记；二进制或一边删除的，副本换成 C 的版本，工蜂自己的版本放到 `aside/` 下并在结果里给出路径，工蜂要保留就把它拷回去。然后基准换成 C。有冲突返回 `conflicted` 与文件列表。
2. **合回**：冻结副本，取相对基准变了的文件。其中仍有本协议标签的冲突标记（`<<<<<<< working-copy` / `>>>>>>> coordinator`）就返回 `conflicted`，什么也不写。再冻结协调者，若这些文件在协调者那边相对基准变过（用户在两步之间改了），返回 `retry`，什么也不写。否则先存落地记录（改动前的内容与改动后的哈希），再把副本版本写进协调者目录，只写工作区文件，不碰索引和分支，最后基准换成副本当前状态。
3. **串行**：服务里所有会改动目录的操作（开出、同步、合回、落地、撤销、丢弃、恢复、清理）排一条队。
4. **撤销**：按落地记录逐个比对协调者里的文件，落地后又被改过的先报 `changed`，`force` 才覆盖。撤销后，副本基准里仍是「已落地」版本的文件改回「落地前」，副本里的工作因此重新成为待落地的改动，可以修改后再落地。

于是同步阶段的三方合并发生在副本里，协调者目录只接收不含本协议冲突标记的完整文件。测试在每个用例之后扫描协调者目录，断言没有任何冲突标记。

### 丢弃与恢复

- git：副本当前状态提交成 `refs/vetta/swarm/<id>/discarded`（父提交是副本的 HEAD），再 `worktree remove --force --force`。恢复时在原路径重新 `worktree add`，`read-tree -u --reset` 到快照，`reset -q`，改动回到未提交状态。
- 克隆：副本目录改名为 `<存放目录>/discarded`，恢复时改回来。
- 恢复出来的副本保留原来的基准，可以照常落地。`forget` 删除副本、快照、引用和落地记录。`prune` 对闲置够久、已丢弃或没有未落地改动的副本逐个 `forget`，供宿主按时清理。

### 写入声明

`WriteClaims` 是纯数据结构：路径相对协调者目录、规范成 `/` 分隔，`.` 代表整个目录；同一路径或一方包含另一方即为重叠；一次声明多个路径时要么全成，要么全不成；`release(owner)` 释放全部，`list()` 用于持久化。写文件工具和沙箱可写路径的接线留给第 2 阶段。

### 给第 2 阶段的端口

```ts
interface WorkingCopyPort {
	open(input: { id: string; dir: string }): Promise<OpenResult>;
	get(id: string): Promise<WorkingCopy | undefined>;
	sync(id: string): Promise<SyncResult>;
	mergeBack(id: string): Promise<MergeBackResult>;
	land(id: string): Promise<LandResult>; // sync，无冲突再 mergeBack，在同一个队列位置里
	undo(id: string, landingId: string, options?: { force?: boolean }): Promise<UndoResult>;
	discard(id: string): Promise<WorkingCopy>;
	restore(id: string): Promise<WorkingCopy>;
	forget(id: string): Promise<void>;
}

type OpenResult =
	| { kind: "copy"; copy: WorkingCopy }
	| { kind: "use-claims"; reason: "no-cheap-clone" | "git-unavailable" | "unborn-repository" | "copies-inside-directory" };
type SyncResult = { status: "synced"; updated: string[] } | { status: "conflicted"; conflicts: SyncConflict[] };
type SyncConflict = { path: string; kind: "text" } | { path: string; kind: "whole-file"; copyVersion: string | null };
type MergeBackResult =
	| { status: "landed"; files: string[]; landingId: string | null }
	| { status: "retry"; files: string[] }
	| { status: "conflicted"; conflicts: SyncConflict[] };
type UndoResult = { status: "unavailable" } | { status: "changed"; files: string[] } | { status: "undone"; files: string[] };
```

`WorkingCopy` 含 `id`、`kind`（`git-worktree` | `clone`）、`coordinatorDir`、`path`、`cwd`、`status`（`open` | `discarded`）。副本状态和落地记录由服务存在 `<根目录>/<id>/` 下；第 2 阶段在 `swarm_member_v1`、`swarm_landing_v1` 里记 id 与 `landingId` 即可，不必复制基准。

### 子代理接线

桌面端的 `CodingAgentSubagentWorkspacePort` 用子代理 id 作副本 id：同一子代理恢复时拿回同一个副本；租约释放时副本保留，只有落地或丢弃能结束它；副本已丢弃时拒绝恢复；开不出副本时，类型声明 `fallback: "error"` 就报错，`fallback: "shared"` 才共享。

内置的 `workflow` 类型原先声明 `isolated, fallback: shared`，但它的提示词按同一目录协作写，也没有合回机制。端口接上后这会让 `dispatch_workflows` 的改动留在副本里，所以同时改成 `shared`。目前没有内置类型声明隔离，第 2 阶段的工蜂类型是第一个。

## 备选方案

- **直接调用桌面端 `worktrees/` 的合回与快照函数。** 它们把冲突标记写进项目目录、只认主检出、状态绑在桌面端全局 JSON 上，git 写死系统 `git`。改成能共用要动 ADR-0172 的行为，而协议真正需要的只是几条 git 管道命令。所以只沿用做法（临时索引快照、`read-tree` 恢复、`merge-file` 逐文件合并），没有共用代码。
- **非 git 目录也用私有 git 仓库做快照。** 能和 git 副本共用一个后端，但没有 `.gitignore` 的目录会把 `node_modules` 之类全部哈希写进对象库，比克隆贵得多。
- **把冲突留在协调者目录、事后提示解决**（ADR-0172 的做法）。违反「协调者目录不出现冲突标记」，而且用户可能正在那个目录里干活。
- **二进制冲突时副本保留工蜂版本。** 工蜂不处理时下一次落地会悄悄覆盖用户的文件。现在默认保留协调者版本，工蜂的版本放在旁边。
- **撤销时让副本也跟着回退。** 工蜂会丢掉它的工作，协调者通常是想让它改了再落地。

## 后果

- 副本里没有被忽略的文件（`node_modules`、`.env`），工蜂要跑构建或测试得先初始化。ADR-0172 的「初始化」还没有接到工作副本上，第 2 阶段要决定是否复用。
- 桌面端副本放在 `~/.vetta` 所在的卷上。项目在其他卷上（比如外接盘）时，非 git 目录拿不到克隆，退回写入声明；git 仓库不受影响。要改善就得按卷挑选副本根目录。
- git 副本是仓库的 linked worktree，会出现在 `git worktree list` 和项目页的 worktree 列表里，第 2 阶段要按 `~/.vetta/swarm/working-copies/` 前缀过滤或标注。
- 同步与合回期间工蜂若还在写副本，冻结之后的写入可能被同步覆盖。第 2 阶段只在工蜂待命时落地。
- 非 git 目录每次同步、合回、检查都要遍历整个目录。遍历在宿主主进程里做，所以限制了并发。3.1 万个文件的目录实测：开副本约 5 秒，检查约 0.25 秒，落地约 1 秒，主进程停顿最大 7ms（原先每次再克隆一份，分别是 10–15 秒、6–14 秒、30 秒）。
- 非 git 目录里的 `node_modules`、`.venv`、`__pycache__` 会克隆进副本供命令使用，但不进基准，也不比较、不同步、不落地，与 git 仓库里被忽略的文件一致。工蜂在副本里装的依赖要由协调者在自己的目录重新安装。
- 远程（SSH）项目的目录不在本机，开不出副本，会按类型声明报错或共享。
- 工蜂改动的文件若本身就含 `<<<<<<< working-copy` 这样的行，会被当成未解决冲突，无法落地。
