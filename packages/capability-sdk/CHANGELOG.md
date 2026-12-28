# Changelog

All notable changes to `@vetta-org/capability-sdk` are documented in this file.

## [0.2.5] — 2026-12-28

### Added

- Navigation domain: `HostedRouteRef.params` carries up to 32 string parameters to a hosted page, so a plugin can open its view on a specific item instead of the start page. Additive on version 1.

## [0.2.4] — 2026-12-25

### Added

- Agent settings domain: image generation settings accept `textToImageModelChoice` and `imageToImageModelChoice`, which let the agent pick an available model on every call instead of using the fixed provider and model. Additive on version 1.

## [0.2.3] — 2026-12-22

### Added

- Skill domain: `SkillInfo.swarm` (`{ color: 0-15 }`) marks swarm skills, which only the user can invoke explicitly; `skill.swarm.read` / `create` / `update` / `delete` let official plugins manage the user's swarm skills. The host validates frontmatter, always writes `disable-model-invocation: true` and a palette color, refuses to overwrite an existing skill, and treats built-in skills as read-only. Additive on version 1.

## [0.2.2] — 2026-12-16

### Added

- Scheduler task capabilities accept optional `precheck` (`command`, optional `timeoutSeconds` 1-3600 defaulting to 30 seconds) on create/update (`null` clears it), expose `precheck` on task outputs, and add `precheckOutput` plus the `precheck-failed` not-run reason to history records. A non-zero exit skips the run without creating a session or calling the model. Additive on version 2.

## [0.2.1] — 2026-12-14

### Added

- Model domain capabilities add `model.gateway.list-providers` and `model.gateway.set` (`DOMAIN_MODEL_CAPABILITIES`, `ModelGatewayProvider`, `ModelProviderGateway`), allowing plugins with `models.gateway` permission to route configured API-key model providers through a local plugin service.
- `ModelProviderConfig` adds optional `contextManagement: "external"` so providers managed by an external compression gateway can opt out of automatic host-side compaction.

## [0.2.0] — 2026-12-07

> 升到 0.2.0：下面「Removed」里的能力与导出已删除，桌面端已不再提供快捷面板。

### Removed

- Quick panel domain capabilities (`quick-panel.trigger.set` / `quick-panel.post-send-behavior.set`) and their exports (`DOMAIN_QUICK_PANEL_CAPABILITIES`, `DOMAIN_QUICK_PANEL_CAPABILITY_CATALOG`, `QUICK_PANEL_TRIGGERS`, `QUICK_PANEL_POST_SEND_BEHAVIORS`, `QuickPanel*` types). Vetta Desktop removed the double-tap modifier quick panel, so these capabilities have nothing to act on. Shortcut binding capabilities (`shortcut.*`) are unchanged.

### Added

- Storage usage domain capabilities (`storage-usage.scan` / `last-scan.get` / `clean`): official plugins can read what the Vetta data directory is made of and clean scanned items. `clean` only accepts candidate ids from a recent scan, never paths, so a caller cannot widen what the host is willing to delete.

## [0.1.3] — 2026-11-11

### Added

- MCP server capabilities accept `sse` (the legacy HTTP+SSE transport) as a server `type` on upsert and in list/detail outputs, for servers that still expose only an SSE endpoint. Prefer `http` (Streamable HTTP) wherever the server supports it. Additive on version 1.
- MCP server capabilities (`mcp.server.list` / `get` / `upsert` / `set-enabled` / `remove`) accept an optional `scope` (`global` | `project`) and project root `cwd`; omitting both keeps the previous global-only behavior. `scope: "project"` requires `cwd` and targets `<cwd>/.vetta/mcp.json`. List and detail outputs gain optional `scope` and `readOnly` (entries from the project's `.mcp.json`). Additive on version 1: existing callers and bindings are unaffected.

### Changed (breaking)

- Scheduler task capabilities (`task.list` / `get` / `history.list` / `create` / `update` / `set-enabled`) move to version 2 and a new task shape: `cron` + `isOnce` become a structured `schedule` (once / interval / hourly / daily / weekly / monthly / custom cron), `cwd` becomes a `runTarget` (new session per run, or one bound session inside a project; `projectCwd` may be omitted on input to use the default conversation), `modelKey` becomes an optional `model` with reasoning level, and `executionMode` / `skill` are removed (automations always run with full access; skills are inline tokens in the prompt). Tasks gain optional webhook `notification` and a `suspendedReason`; history records add `skipped` / `missed` statuses with a reason. Old-shape input fails schema validation instead of being misread, and version-1 bindings no longer resolve.

### Fixed

- Preserve `reasoningLevels` and `defaultReasoningLevel` when updating model providers, including plugin-owned model catalogs, instead of silently removing them during input parsing.

## [0.1.2] — 2026-09-17

- Media Provider 协议升级到 v5：生成能力可声明模型目录与默认模型，宿主会校验显式模型并解析默认值。
- Agent 图片生成设置在 Provider 偏好之外增加文生图、图生图模型偏好；旧配置仍按 Provider 默认模型工作。

## [0.1.0] — 2026-09-14

首次发布到 npm。此前它只作为 workspace 包在仓库内被引用，但 `@vetta-org/plugin-sdk`
已经在运行时 import 它的 skill 展示 schema，发布后者必须先发布它。

### Added

- 能力契约层：稳定的能力 token、id、输入/输出类型、约束、授权、会话合同与错误码。
- 子路径导出 `./access`、`./foundation`、`./domain`。

合同本身自 `094abe091` 起在仓库内演进，未在 npm 上留下中间版本；0.1.0 即首个公开版本。
