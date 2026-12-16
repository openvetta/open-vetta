---
status: accepted
---

# Git 项目的会话可以在 worktree 里运行

同一个 Git 项目里开几个会话并行干活时，它们共用一个工作目录：改动互相覆盖，跑测试时读到彼此写了一半的文件，本轮审阅也只能事后按工具调用去猜哪些改动是谁的（Git 插件的原地归属，见 `packages/plugins/presets/git/README.md`）。原地归属能把别人的改动标出来，但分不开、也拦不住。真要并行，得让每个会话有自己的目录。

Codex、Cursor 的做法相同：默认在项目目录里改，用户想并行时为任务开一个 `git worktree`。worktree 共享仓库的对象库，不重复存历史，只多一份检出的文件。代价是检出里没有被忽略的文件（`node_modules`、`.env`），新目录要初始化才能跑起来；以及改完要合回去。openvetta/open-vetta#164 提出同样的需求。

## 决定

默认行为不变。Git 项目的新会话页多一个分支选择，用户可以让会话在一个已有的或新建的 worktree 里运行。

### 入口

新会话页选项行（`NewSessionOptionsRow`）在项目选择器右边加一枚分支 chip，只在选中的项目是本机 Git 仓库、目标是单个 Agent 时出现。远程（SSH）项目、非 Git 目录、团队目标不显示。

chip 默认显示主目录当前所在的分支，表示「在项目目录里运行」，和今天一样。点开是一个菜单：

- **项目目录**：主目录及其当前分支，默认选中。
- **已有 worktree**：`git worktree list --porcelain` 列出的其他 worktree，每项显示分支和路径；已经有会话在用的标出来，仍可选（选了就和那个会话共用目录）。
- **新建 worktree**：选一个起点分支（默认主目录当前分支），填新分支名（预填 `vetta/<短 id>`，可改）。

菜单里不提供「切换到某个分支」：在主目录里切分支会把同目录其他会话的文件一起换掉。要在别的分支上工作，就开一个检出那个分支的 worktree。

### 什么时候创建

选择只是新会话草稿的一部分，按下发送才 `git worktree add -b <分支> <路径> <起点>`。选了却没发的不会留下目录。创建期间发送按钮显示「正在创建 worktree…」，与新建项目时的 `preparingProject` 一样。失败时停在新会话页，草稿保留，提示 git 的报错（分支已存在、起点不存在等）。

### 放在哪里

`~/.vetta/worktrees/<仓库目录名>-<仓库路径短哈希>/<分支名>`，分支名里的 `/` 换成 `-`。放在仓库外，不会出现在项目的文件树和 `git status` 里，也不会让仓库父目录多出一堆兄弟目录。代价是路径不直观，所以会话页的分支徽标里提供「在访达中显示」。

### 会话怎么绑定 worktree

沿用 ADR-0007 的做法：会话记录仍存在项目目录的分片里，侧栏里它照旧列在这个项目下；运行目录是 worktree，写进会话文件头的 `cwd`，重开时从文件头读回。

- `DesktopCodingAgentSessionConfig` 加一个可选字段 `worktreePath`；`resolveDesktopSessionConfig` 在 `cwdFromExistingHeader` 之后、`ensureConversationSubCwd` 之前取它。主进程先确认它是这个项目所在仓库登记过的 worktree，再放行。
- 项目是仓库的子目录时（`/repo/apps/web`），会话在 worktree 的同一子目录里运行（`<worktree>/apps/web`）。
- 宿主有几处按会话的 `cwd` 找所属项目（会话列表的变更通知、项目级 MCP 配置），现在靠 `resolveSessionListCwd` 把「对话」子目录映射回项目。worktree 会话也走这里：主进程在 `~/.vetta/worktrees/state.json` 里记下「运行目录 → 项目目录」，绑定时写入，删除 worktree 时移除。同一个文件还记着 Vetta 建过哪些 worktree（起点提交、分支是不是它建的）和用户允许过的初始化命令。
- 分支名不另存，从 `git worktree list` 按路径查。会话页顶栏加一枚分支徽标，只在运行目录是 worktree 时出现。
- 文件面板、Git 面板、本轮审阅都跟随会话的运行目录，不需要改：worktree 本身就是一个 Git 工作目录，审阅快照的私有索引落在 `.git/worktrees/<名>/` 下，随 worktree 一起删除。

### 初始化

仓库里可以放 `.vetta/worktrees.json`：

```json
{
  "copy": [".env", ".env.local"],
  "setup": ["bun install"]
}
```

- `copy`：从主目录复制到新 worktree 的文件，通常是被忽略的配置。只接受仓库内的相对路径。
- `setup`：在新 worktree 里依次执行的命令。macOS 与 Linux 用用户的登录 Shell（`$SHELL -lc`），Windows 用 `cmd /d /s /c`。

只在新建 worktree 时执行，在第一条消息发出之前跑完，期间显示当前命令。失败时不自动开始，弹窗给出失败的命令和输出，用户选「仍然开始」或「取消」（取消会删掉刚建的 worktree 和分支）。没有这个文件就什么都不做。

这个文件随仓库来，克隆来的仓库里可能写着任意命令。所以命令第一次执行前，以及内容变了之后，要列出来请用户确认；确认记录按仓库存在主进程（内容的哈希），渲染进程只能请主进程执行已确认的那一份。用户拒绝时只复制文件、不跑命令。

### 合回主目录

worktree 会话的 Git 面板照常可以提交、推送；分支怎么合并、要不要开 PR，由用户按自己的流程决定。

另外提供「应用到项目目录」（分支徽标的菜单里）：把 worktree 相对分叉点的全部改动（含未提交的）逐个文件合进项目目录。适合「在旁边试一版，满意了拿回来」的用法，不要求先提交。

- 分叉点是 worktree 的 `HEAD` 与项目目录 `HEAD` 的 `merge-base`。worktree 的当前内容用私有索引拍成一棵树（与本轮审阅的快照同一个办法），和分叉点比出改了哪些文件。
- 每个文件做三方合并：分叉点的版本是共同祖先，项目目录里的文件是「我方」，worktree 里的文件是「他方」，用 `git merge-file`。只有一边改过的直接取改过的一边；两边都改了同一处的留下冲突标记。新增、删除照同样的规则处理；二进制文件两边都改过时不动项目目录里的，记为冲突。
- 只写工作区文件，不切换项目目录的分支，不碰暂存区。`git apply --3way` 做不到这一点：它要更新索引。
- 结束后列出应用了几个文件、哪些有冲突。

### 清理

- **删除会话**：如果它的运行目录是 `~/.vetta/worktrees/` 下的 worktree，确认框多一个勾选「同时删除 worktree」。worktree 干净时默认勾选；有未提交的改动时默认不勾，并写明会丢失。同一 worktree 里还有别的会话时不提供这个勾选。用户自己在别处建的 worktree 不删。
- **分支**：Vetta 建的分支（`vetta/` 开头）在 worktree 删除时，如果相对起点没有任何新提交，一并删掉；有提交的保留，用户可能还要合并或已经推送。用户自己的分支一律不动。
- **worktree 被手动删掉**：`ensureSessionWorkingCwd` 现在会 `mkdir` 出一个空目录，必须改掉。会话的运行目录是 worktree 而目录不在了，打开会话时报错，说明 worktree 已删除。之后 `git worktree list` 会把它标成 prunable，列菜单时顺手 `git worktree prune`。
- 留在 Git 插件存储里的本轮审阅会在下次读回时因为快照树不在而自动丢弃。

### 受影响的宿主代码

- `ensureSessionWorkingCwd` 会给不存在的运行目录 `mkdir`。worktree 被删后重开会话时不能这样做，改为报错说明 worktree 已删除。
- `allowProjectRoot` 要放行 worktree 路径（`resolveDesktopSessionConfig` 对不同于项目目录的运行目录已经这样做）。
- `official.sessions.listRunningCwds` 与运行态广播的 `cwd` 是会话真正的运行目录，worktree 会话给的是 worktree 路径，不映射回项目：Git 插件的本轮审阅要的正是运行目录。
- git 命令直接执行 PATH 上的 `git`（启动时 `GitToolManager.applyEnv` 已把托管 MinGit 加进 PATH）。没有 git 时分支 chip 不显示。

## 不做

- **远程项目。** worktree 要建在远端，初始化也要在远端跑，单独设计。
- **团队会话。** 团队成员共用一个工作空间，要不要每人一个 worktree 是另一个问题。
- **自动合并分支、自动开 PR。**
- **依赖目录用写时复制省空间。** 先看 `setup` 够不够用。

## 分期

1. 本文的入口、创建、绑定、初始化、应用到项目目录、清理。
2. 项目详情页的 worktree 管理区：列出全部 worktree（分支、路径、是否有未提交改动、关联会话），新建、打开、删除、从 worktree 开新会话。
3. 从 PR 开会话：列出仓库的开放 PR，检出分支并新建 worktree。依赖 GitHub 授权。

## 已知限制

- 宿主里还有别的按会话 `cwd` 存的东西（例如项目记忆）没有逐一核对，worktree 会话可能拿到一份独立于项目的状态。
- 重开一个 worktree 已被删除的会话只会报错，不提供只读查看。
