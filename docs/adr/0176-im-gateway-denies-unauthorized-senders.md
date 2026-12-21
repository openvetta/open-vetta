---
status: accepted
---

# IM 网关默认拒绝未授权发送者

## 背景

- 此前 8 个 IM transport（discord、feishu、imessage、signal、slack、telegram、wechat、whatsapp）在用户白名单为空时放行所有私聊；Discord 服务器消息、Telegram 群聊与按钮回调、WhatsApp 群聊只看是否 @ 机器人而不校验发送者；Signal / iMessage 群消息全部放行。Feishu、WeChat 没有用户白名单。
- 上层 router、斜杠命令、自动化投递目标提议（`delivery_chat`）没有任何鉴权。
- IM 会话此前以 `full-access` 执行模式运行，叠加空白名单放行等于远程任意命令执行面。
- 未授权消息在进入 router 之前就会下载附件、刷新微信配额窗口与写入 context token。

## 决定

1. **空白名单 = 拒绝所有人**：所有渠道一致，不提供「放行所有人」通配符。
2. **单一鉴权点**：新增 `apps/im-gateway/internal/access` 包，提供纯函数策略（`Policy.Decide`）、每用户令牌桶限流、去重审计日志与配对窗口；`access.Gate` 包在 router 外层作为 transport 的 `MessageHandler`。transport 只保留平台特有范围过滤（Slack 频道、Discord 服务器、点名判断、聊天类型）。
3. **身份规范化**：按平台规范化发送者 ID（WhatsApp / Signal 只保留数字或 UUID，iMessage 小写去空白，其余去空白）；transport 通过 `InboundMessage.SenderAliases` 提供备用身份。
4. **群聊策略**：非私聊消息必须同时满足 bot 被点名（`InboundMessage.Addressed == true`）且发送者在白名单；Signal / iMessage 无法判断点名，群消息一律拒绝。
5. **配对流程**：桌面端生成一次性 8 位 Crockford base32 配对码（10 分钟有效），经 `access_pairing_start` 帧下发；窗口期内私聊发送匹配的文本即配对成功，sidecar 回 `access_paired` 事件、桌面端把该账号并入白名单。连续 5 次错误码或过期后窗口作废。独立模式不支持配对，需显式填写白名单。
6. **属主自动入表**：飞书扫码注册拿到的 `openId`、微信绑定拿到的 `ilinkUserId` 自动并入白名单；微信存量用户的旧 `ilinkUserId` 在加载配置时自动迁移进 `allowedUserIds`。
7. **未授权消息无副作用**：静默丢弃，不回复、不建队列、不提议投递目标、不下载附件（transport 在下载前调用 `transport.Admit` 预检）、不刷新微信配额与 context token。
8. **限流与审计**：已授权发送者每用户令牌桶（容量 10、每 3 秒补 1），超限丢弃并每分钟最多回复一次提示；每次拒绝 / 配对 / 限流写结构化日志，同一发送者拒绝日志 10 分钟内去重。
9. **IM 会话默认 sandbox**：桌面端为 IM 子进程传 `--execution-mode`（缺省 `sandbox`），可显式切换 `full-access`；sandbox 越界请求 fail-closed 拒绝；sidecar 对所有交互式 `extension_ui_request` 立即回 `{cancelled:true}`，避免回合挂住。

## 备选方案

- **每个 transport 各自改语义**：分散鉴权逻辑、容易漂移，拒绝。
- **首次使用即信任（首条私聊自动登记属主）**：公开 bot 的第一条私聊可能来自任何人，拒绝。
- **「放行所有人」通配符**：与安全默认值冲突，拒绝。
- **等待后续审批层（P1-06）再收紧**：IM 没有审批界面，必须先 fail-closed，拒绝。

## 后果

- 升级后未设置允许账号的已启用渠道会拒绝所有消息，需要在桌面端用配对码把账号加入白名单；桌面端在渠道卡片上显示空名单警告。
- Signal / iMessage 群聊功能丢失。
- 新增配置与协议字段均为增量（`omitempty`），旧 sidecar 忽略未知字段；配对帧通过 ready 事件的 `access_pairing` 能力协商。
- 独立模式（`im-gateway start`）必须显式填写白名单。
