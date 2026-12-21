---
status: accepted
---

# 模型请求与 OAuth 如实申报 Vetta 身份

## 背景

`@vetta/ai` 从上游继承了多条订阅类 OAuth 通道与请求伪装逻辑：

- Anthropic 路径按密钥格式（`sk-ant-oat…`）触发，伪造 `user-agent: claude-cli/…`、`anthropic-beta: claude-code-20250219,oauth-2025-04-20`、`x-app: cli`，在系统提示最前面注入 `You are Claude Code…`，并将工具名改写为 Claude Code 的大小写；`utils/oauth/anthropic.ts` 内嵌了 Claude Code 的 OAuth client id。
- GitHub Copilot 路径使用 VS Code Copilot 的 OAuth client id 及 `GitHubCopilotChat` / `Editor-Version` / `Editor-Plugin-Version` / `Copilot-Integration-Id` 请求头。
- OpenAI Codex 路径借用 Codex CLI 的 client id 并上报 `originator: pi`。
- Google Gemini CLI / Antigravity 路径内嵌借用的 OAuth client id / client secret，伪造 `google-cloud-sdk vscode_cloudshelleditor/0.1` / `antigravity/…` 请求头，并对 Antigravity 注入 `[ignore]…[/ignore]` 系统提示。

这些做法让终端用户承担订阅账号封禁与违反服务条款的风险，也给开源仓库带来合规与信誉风险；同时仓库本身已有如实的 `getClientUserAgent()`（`Vetta/<version>`）。

## 决定

1. **如实身份**：所有模型请求和 OAuth 请求只申报 Vetta 自己的身份（`User-Agent` 使用 `getClientUserAgent()`，`originator` / `userAgent` 等身份字段使用 `vetta`）。
2. **禁止借用他人身份与凭据**：源码中不包含任何第三方产品的 OAuth client id / client secret、User-Agent、编辑器版本头、集成 id、系统提示身份声明，也不按第三方产品改写工具名。新增质量守卫 `scripts/quality/check-vendor-identity.mjs` 防止回流。
3. **移除无授权内置订阅登录**：删除内置的 `anthropic`、`github-copilot`、`openai-codex`、`google-gemini-cli`、`google-antigravity` OAuth Provider 及 `pi-ai` 登录 CLI；保留通用的 `registerOAuthProvider()` 注册表供扩展用自有 OAuth App 接入。
4. **明确拒绝订阅令牌**：识别到 Anthropic 订阅令牌（`sk-ant-oat…`）时，在发请求前抛 `AI_AUTHENTICATION_FAILED`（不发出任何 HTTP 请求），并在 Desktop 设置页保存校验与模型诊断中给出中英文提示，引导用户改用 Anthropic Console API Key。
5. **逐 Provider 边界**：
   - **Anthropic**：移除 OAuth 登录、`ANTHROPIC_OAUTH_TOKEN`、冒充头、系统前导语与工具名改写；保留官方 API Key 路径。
   - **GitHub Copilot**：移除 VS Code OAuth 登录流程；保留不含第三方身份的请求协议分支与 `COPILOT_GITHUB_TOKEN` 环境变量读取。
   - **OpenAI Codex**：移除 Codex CLI OAuth 登录；保留 `openai-codex-responses` 请求适配器，改报 `originator: vetta` 与 Vetta UA。
   - **Google Gemini CLI**：移除借用 client id/secret 的 OAuth 登录；保留 `google-gemini-cli` 请求适配器，改报 Vetta UA 并移除 `X-Goog-Api-Client`（协议字段 `Client-Metadata` 暂保留）。
   - **Google Antigravity**：整体移除（含 `KnownProvider` 成员、端点回退、系统提示注入、UA 与示例扩展）。

## 备选方案

- **保留冒充分支但默认关闭**：只要代码仍在仓库中且按密钥格式或开关触发，合规风险与账号封禁风险仍然存在，拒绝。
- **将冒充逻辑迁到外部插件**：ADR-0104 允许上游 OAuth 逻辑归属插件，但将第三方身份冒充移到插件中仍然是冒充，拒绝。
- **合规接入订阅通道（列为后续独立工作项）**：使用维护者自有 GitHub / Google OAuth App、ChatGPT 用户自有动态 client 流程，或在确认 Anthropic 政策后通过官方 Claude Agent SDK 驱动本机 `claude` 并如实申报 `CLAUDE_CODE_ENTRYPOINT=vetta`。均不在本次止血范围内。

## 后果

- 使用 `sk-ant-oat…` 的 Desktop 用户保存新配置时被拦截，旧配置在设置页显示错误提示，发起请求前失败；CLI 的 `ANTHROPIC_OAUTH_TOKEN` 不再生效，需改用 `ANTHROPIC_API_KEY`。
- 通过旧 `auth.json` 保存了 5 个内置订阅 OAuth 凭据的 CLI 用户在令牌过期后无法刷新，需改用各服务商 API Key。
- `@vetta/ai` 移除了 `loginAnthropic`、`loginGitHubCopilot`、`loginOpenAICodex`、`loginGeminiCli`、`loginAntigravity` 等公共导出、`pi-ai` bin，以及 `KnownProvider` 中的 `"google-antigravity"`。
