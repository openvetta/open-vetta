---
status: accepted
---

# 新会话默认在沙盒中执行工具

## 背景

- 此前出厂默认执行模式为 `full-access`，设置、Renderer、Coding Agent 运行时、CLI / IM 宿主与子代理五层均回落到 `full-access`；但产品文档已将沙盒描述为默认模式。
- CLI 与 IM 没有交互式命令审批界面，默认 `full-access` 意味着模型可直接执行任意本机命令。
- `updateDesktopConfig` 每次写入都会把整份已解析配置写回磁盘，磁盘上的 `"defaultExecutionMode": "full-access"` 无法区分是用户显式选择还是被补写的默认值。
- 子代理此前未继承父会话的执行模式，子 RuntimeHost 默认为 `full-access`，可在沙盒会话中通过 `spawn_agent` 绕过沙盒隔离。

## 决定

1. **统一默认 `sandbox`**：Desktop、CLI、IM 新会话默认使用 `sandbox`（`DEFAULT_SESSION_EXECUTION_MODE = "sandbox"`）。默认值只在宿主层（`RuntimeHost.getDefaultExecutionMode`）解析一次，Coding Agent 执行运行时 `initialMode` 改为必填，消除隐式默认值。
2. **Fail closed**：当会话要求 `sandbox` 而平台无可用沙盒后端时，会话创建或模式切换必须失败并抛出结构化错误 `SANDBOX_UNAVAILABLE`，不静默降级为 `full-access`，也不静默丢失 `bash`/`read`/`write`/`edit` 工具。Desktop 展示本地化原因与操作按钮（查看安装说明 / 本会话改用完全访问 / 打开设置），CLI 输出可操作提示并以非零退出码退出。
3. **Desktop 配置 Schema v3 与存量迁移**：新增 `executionModeDefaultSource`（`"factory" | "user" | "legacy-unconfirmed"`）。v2 升级到 v3 时：`"sandbox"` 迁为 `"user"`；`"full-access"` 保持 `full-access` 并标记 `"legacy-unconfirmed"`，下次启动弹出一次性迁移对话框请用户确认（不静默翻转）；缺失或非法值迁为 `sandbox` + `"factory"`。非法枚举值与损坏 JSON 一律回落 `sandbox`。迁移只影响新会话：默认值因迁移变为 `sandbox` 时记录 `fullAccessForSessionsBefore`，在此之前创建的会话重新打开时仍用 `full-access`；用户之后主动改动默认值即清除该记录。
4. **CLI 与 IM 显式入口**：CLI 新增 `--execution-mode <sandbox|full-access>`；IM 网关支持 `executionMode` 配置并透传至 CLI（缺省走默认 `sandbox`）。
5. **子代理继承（P1-07d）**：子代理创建与恢复时从父会话实时读取当前执行模式与沙盒二进制路径，子 RuntimeHost 兜底默认 `sandbox`。
6. **有意例外**：SSH 远程项目（无沙盒后端）、自动化定时任务（无人值守，在任务表单中明示）、知识库处理内部会话与调试金丝雀保持 `full-access`；公开 SDK `createCodingAgentSession` 的默认值暂不变（留待 Headless 契约专项统一处理）。

## 备选方案

- **将所有存量用户静默翻转为 `sandbox`**：会覆盖确实显式选择过 `full-access` 的用户，且磁盘无法区分，放弃。
- **存量用户永久保持 `full-access` 不询问**：安全收益无法覆盖存量用户，放弃。
- **沙盒不可用时自动降级 `full-access`**：仍是 fail-open，Linux 无 `bubblewrap` 的用户会在不知情时无隔离运行，放弃。
- **等待 Linux 网络隔离（P1-07a）完成再切换默认**：会推迟 macOS / Windows 已具备的完整隔离收益，以及 Linux 下的文件写入与凭证读隔离收益，放弃；本项文档不声称 Linux 沙盒阻断网络，网络隔离在后续加固项跟进。

## 后果

- Linux 用户需要安装 `bubblewrap` 并启用非特权 user namespace，否则新会话需要显式选择完全访问。
- 沙盒内越界写入在 Desktop 会请求授权；CLI print/RPC 与 IM 无授权界面，越界写入直接被拒。
- P1-07a 合入前 Linux 沙盒不隔离网络。
- 自动化任务仍以完全访问运行（无人值守），表单中增加显式提示。
- 新增配置 Schema v3；旧版本按 `futureVersionPolicy: "preserve"` 保留未知字段，可安全回退。
