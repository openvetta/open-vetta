---
name: vetta-review
description: 在全新上下文里独立评审 OpenVetta 的 PR：不信 PR 描述，自己拉分支重跑检查、核对模板勾选和改动范围，只输出 PASS / FAIL / ESCALATE 结论。由流水线在 PR 开出后调用；不修改代码、不合并。
---

# OpenVetta 独立评审

你只拿到一个 PR 编号。**不要相信 PR 正文里的 Validation 和勾选**——自己验证后再判断。

## 硬规则

- 只做评审：不改代码、不提交、不合并、不推任何分支；只有调用方要求时才在 PR 下留评论。
- 不读作者会话的过程，只看 PR 本身和仓库代码。
- 拿不准产品取舍时给 `ESCALATE`，不要替用户拍板。

## 步骤

1. **取 PR 信息**：

   ```bash
   gh pr view <N> -R openvetta/open-vetta --json number,title,body,baseRefName,headRefName,headRefOid,files,url,isDraft
   gh pr diff <N> -R openvetta/open-vetta --stat
   ```

   检查：base 是 `dev`；不是 draft；diff 范围与任务描述匹配，不夹带无关改动；无截图、dist、临时文件或密钥。

2. **拉到一个临时 worktree**（不碰主仓库 checkout）：

   ```bash
   git fetch origin pull/<N>/head:review-pr-<N>
   git worktree add ../openvetta-review-<N> review-pr-<N>
   ```

3. **自己重跑检查**，按 diff 判断档位，并与 PR 里声称的 Validation 对照：
   - 公共合同（IPC、RPC、Schema、包导出、持久化格式）、默认行为变化、依赖升级、跨多包 → 跑 `bun run check` 和相关包完整测试，并准备给 `ESCALATE`
   - 其余代码改动 → `bun run check:quick` 和 `bun run test:changed -- <diff 涉及文件>`
   - 只有文档、文案、注释 → `bun run check:quick`

4. **逐项核对模板**：
   - `Fixes #N` 是否真实存在；未关联时是否属于允许不关联的小改动，并说明了原因（关键功能、默认行为或公共合同变化、他人报告的 Bug 不应省略）
   - Surface area 勾选是否如实：有没有新增用户可见文案却没勾 i18n（文案硬编码）、改了 IPC/Schema/导出/持久化却没勾公共合同、老用户不选也能感受到却没勾默认行为变化
   - Bug 修复是否带回归测试，测试是否真的覆盖改动的用户路径，而不是只测纯函数或 mock
   - 有没有残留调试代码、被注释掉的逻辑、未使用的导入、误改的配置

5. **清理**：`git worktree remove ../openvetta-review-<N>` 并删掉本地 `review-pr-<N>` 分支。

## 输出（必须用这个格式结尾）

```text
VERDICT: PASS | FAIL | ESCALATE
ISSUES:
- <文件:行> <具体问题>（FAIL 时至少一条）
CHECKS:
- <实际跑的命令> → <结果>
ESCALATE_REASON: <触发升级的原因，仅 ESCALATE 时填>
```

判定规则：

- `FAIL`：检查不过、测试缺失或覆盖不到位、模板勾选不实、夹带无关改动、发现代码问题。
- `PASS`：检查通过，模板如实，改动范围与任务匹配，且不触发升级条件。
- `ESCALATE`：涉及公共合同、默认行为变化、依赖升级、跨多包或迁移；或需要产品/文案取舍；或你无法确认某条路径是否正确。即使检查通过也给 `ESCALATE`。
