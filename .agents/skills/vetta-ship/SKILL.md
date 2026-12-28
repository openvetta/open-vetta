---
name: vetta-ship
description: 把 OpenVetta 的改动收尾成可评审的 PR：按影响面分级验证、按仓库规则提交、推分支、按 PR 模板开或更新 PR。只在用户明确要求走 PR、开 PR 或更新 PR 时使用；日常提交和推送不用它；不合并、不发版。
---

# OpenVetta 提交与开 PR

## 硬规则

- 只在任务自己的分支上操作，不在 `dev` / `main` 上直接提交；日常直接提交 `dev` 的流程不经过本 skill。
- **不合并**、不打 tag、不发版、不推 `main`。合并由评审通过后的调用方执行。
- 不 force-push，不 `git add .` / `git add -A`，不 `--no-verify`，不加 `Co-Authored-By`。
- 所有 `gh pr` 命令带 `-R openvetta/open-vetta`，base 一律是 `dev`。
- 不提交截图、`dist`、临时日志；不为托管图片开任何孤儿分支。
- 提交信息与仓库规则以根 `AGENTS.md` 为准；PR 正文以 `.github/pull_request_template.md` 为准。

## 1. 定档

先判断改动档位，验证深度跟着档位走，不要一律跑最重的：

| 档 | 范围 | 必须跑 |
| --- | --- | --- |
| **S** | ≤3 个文件，文档、错字、注释、纯文案或样式，不改行为 | `bun run check:quick`；有对应测试文件时 `bun run test:changed -- <改动文件>` |
| **M** | 单个包内的功能或 Bug 修复 | 上一条 + `bun run test:changed -- <改动文件>`；涉及公共合同或跨包再加 `bun run test:pkg <包名>` |
| **L** | 公共合同（IPC、RPC、Schema、包导出、持久化格式）、默认行为变化、依赖升级、跨多个包、迁移 | `bun run check` + 受影响包的完整测试 |

- 拿不准就升档。
- Bug 修复必须有一条在旧代码上会失败的回归测试（写法见 `.agents/skills/vetta-testing/SKILL.md`）。
- 任何没跑的检查都要在 PR 的 Validation 里写明「未运行及原因」，不得声称跑过。

## 2. 提交

1. `git status -s` 和 `git diff --stat` 确认只有本次任务的改动，保留别人未提交的改动。
2. 小步提交：一个逻辑点一个提交（例如改实现、补测试、补 i18n 文案分三个提交）。同一个任务的所有提交都留在当前分支，不新开 PR。
3. 逐个路径 `git add <path>`，`git diff --cached --stat` 核对后再提交。
4. 提交信息中文多行：标题（`fix(desktop): …` 语义化前缀）+ 空行 + 1–3 句正文说明为什么和影响；关联工单在末尾空一行写 `fixes #N` / `closes #N`。

## 3. 推分支并开 PR

1. 分支落后于 `origin/dev` 时，先把 `origin/dev` 合入（或变基到）当前分支，解决冲突后重跑对应档位的检查。
2. `git push -u origin HEAD`。
3. PR 正文写到临时文件（如 `/tmp/pr-body.md`），用 `--body-file` 传入，按模板填全：
   - `Fixes #N`：关键功能、会改默认行为或公共合同的改动、他人报告的 Bug 必须关联 issue；小改进、顺手修的 Bug、文档文案、内部重构可以不关联，删掉这一行并在正文说明原因即可
   - **Why**：为什么改
   - **What users will see**：用户能看到的变化；纯内部改动勾选 None
   - **Surface area**：如实勾选 UI / 快捷键 / i18n / 插件等 / 公共合同 / 默认行为变化 / None
   - **Validation**：实际跑过的命令和结果；未运行的写明原因
   - **Screenshots**：仅在勾选 UI 时提供，图片用 `gh pr create/edit --attach <路径>#<说明>` 上传，不提交进分支
4. 开 PR：

   ```bash
   gh pr create -R openvetta/open-vetta --base dev \
     --title "<与主提交一致的标题>" --body-file /tmp/pr-body.md
   ```

   已有 PR 时改用 `gh pr edit` 更新标题、正文或补截图。

## 4. 交付给调用方

结束时返回：PR 编号与链接、档位、跑过的检查及结果、Surface area 勾选、未运行的检查及原因、是否还有遗留问题。不要顺手合并。
