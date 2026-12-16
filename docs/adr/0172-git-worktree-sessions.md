---
status: proposed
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

`~/.vetta/worktrees/<仓库目录名>-<仓库路径短哈希>/<分支名>`，分支名里的 `/` 换成 `-`。放在仓库外，不会出现在项目的文件树和 `git status` 里，也不会让仓库父目录多出一堆兄弟目录。代价是路径不直观，所以会话页提供「在 Finder 中显示」和「在编辑器中打开」。

### 会话怎么绑定 worktree

沿用 ADR-0007 的做法：会话记录仍存在项目目录的分片里，侧栏里它照旧列在这个项目下；运行目录是 worktree，写进会话文件头的 `cwd`，重开时从文件头读回。

- `DesktopCodingAgentSessionConfig` 加一个可选字段，指定运行目录；`resolveDesktopSessionConfig` 在 `cwdFromExistingHeader` 之后、`ensureConversationSubCwd` 之前取它。
- 分支名不另存，从 `git worktree list` 按路径查。会话列表和会话页顶栏据此显示分支。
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
- `setup`：在新 worktree 里依次执行的命令，用项目的命令 Shell 设置。

只在新建 worktree 时执行，在第一条消息发出之前跑完，期间显示当前命令和输出。失败时给三个选项：查看输出、仍然开始、取消（取消会删掉刚建的 worktree）。没有这个文件就什么都不做。

### 合回主目录

worktree 会话的 Git 面板照常可以提交、推送；分支怎么合并、要不要开 PR，由用户按自己的流程决定。

另外提供「应用到项目目录」：把 worktree 相对分叉点的全部改动（含未提交的）生成补丁，在主目录 `git apply --3way`。不切换主目录的分支，不动暂存区。有冲突的文件留下冲突标记并列出来。适合「在旁边试一版，满意了拿回来」的用法，不要求先提交。

### 清理

- **删除会话**：如果它的 worktree 没有其他会话在用，确认框多一个勾选「同时删除 worktree」。worktree 干净时默认勾选；有未提交的改动时默认不勾，并写明会丢失。分支保留。
- **worktree 被手动删掉**：`ensureSessionWorkingCwd` 现在会 `mkdir` 出一个空目录，必须改掉。会话的运行目录是 worktree 而目录不在了，就只读打开会话，提示 worktree 已删除。之后 `git worktree list` 会把它标成 prunable，列菜单时顺手 `git worktree prune`。
- 留在 Git 插件存储里的本轮审阅会在下次读回时因为快照树不在而自动丢弃。

### 受影响的宿主代码

- `listRunningCwds` 返回会话文件头里的 `cwd`，worktree 会话返回的是 worktree 路径。侧栏「项目正在运行」要把 worktree 路径映射回项目。
- `allowProjectRoot` 要放行 worktree 路径（`resolveDesktopSessionConfig` 对不同于项目目录的运行目录已经这样做）。
- git 命令走主进程现有的 Git 检测（`apps/desktop/src/main/runtimes/git-detection.ts`），没有 git 时不显示 chip。

## 不做

- **远程项目。** worktree 要建在远端，初始化也要在远端跑，单独设计。
- **团队会话。** 团队成员共用一个工作空间，要不要每人一个 worktree 是另一个问题。
- **自动合并分支、自动开 PR。**
- **依赖目录用写时复制省空间。** 先看 `setup` 够不够用。

## 分期

1. 本文的入口、创建、绑定、初始化、应用到项目目录、清理。
2. 项目详情页的 worktree 管理区：列出全部 worktree（分支、路径、是否有未提交改动、关联会话），新建、打开、删除、从 worktree 开新会话。
3. 从 PR 开会话：列出仓库的开放 PR，检出分支并新建 worktree。依赖 GitHub 授权。

## 待定

- 存放位置是 `~/.vetta/worktrees/` 还是仓库旁边，要不要做成设置项。
- 「应用到项目目录」用补丁 `git apply --3way`（不要求提交），还是要求先提交再 `git merge`。
- `setup` 失败时默认是阻止开始，还是允许直接开始。
- 删除 worktree 时要不要一并提供删除分支。
