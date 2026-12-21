---
status: accepted
---

# 沙箱命令按单条申请提权

## 背景

- 沙箱会话（ADR-0175）里，命令只有两个极端：要么整个会话切到完全访问，要么这条命令断网、读不到系统凭据。装依赖、拉代码、调接口都要放开整个会话。
- 蜂群工蜂要在沙箱会话里调用 `claude -p` 这类外部 headless agent。它们既要联网，又要读 macOS 钥匙串里的登录凭据；只放开网络不够（实测在 Seatbelt 里只放开网络时，`claude -p` 仍报 `Not logged in`）。
- 越界读写已有逐次审批（`file.read` / `file.write`，拒绝 / 允许本次 / 本会话不再询问），命令没有对应的申请方式。
- 子代理继承父会话的执行模式，但它的沙箱审批带着子会话 id 发出，桌面端按当前会话过滤权限抽屉，请求永远显示不出来，子代理一直卡在等待。

## 决定

1. **命令工具上的两个可选参数**：`bash` / `shell` 共用的 schema 增加 `sandbox_permissions`（`"network"` 或 `"unsandboxed"`）与 `justification`（申请原因，最多 200 字符，展示给用户）。两种执行模式下 schema 完全一样，不按模式增减字段，避免切换模式打断提示词缓存；完全访问会话忽略这两个参数。带了 `sandbox_permissions` 却没写原因时，命令不运行，直接报错。
2. **两档提权**：
   - `network`：只放开网络这一维，文件读写限制和敏感路径拒绝规则不变。
   - `unsandboxed`：这一条命令不套沙箱，走宿主完全访问模式下的命令执行路径，用于需要系统凭据、钥匙串等沙箱无法细分放行的命令。它仍受沙箱会话命令工具的限制：只能前台运行，默认超时与沙箱命令相同。
3. **审批复用沙箱权限流**：申请走与越界读写相同的会话扩展函数，选项仍是拒绝 / 允许本次 / 本会话不再询问；请求里带命令、目录、档位、原因，`unsandboxed` 另带程序名。授权粒度：
   - `network` 的会话授权覆盖本会话之后的所有命令；授权后不带参数的命令也带网络运行。
   - `unsandboxed` 的会话授权只覆盖同一个程序：取命令里写的第一个程序名原样比较（`claude` 与 `./claude` 算两个）。命令必须是单个简单命令；管道、`&&` / `;` 连接的多条命令、命令替换、前置环境变量赋值，或 `bash`、`env`、`sudo`、`xargs` 这类专门启动别的命令的程序，都认不出单一程序，此时只能允许本次（与敏感路径相同，界面隐藏「本会话不再询问」）。
   - 拒绝后命令不运行，工具结果明确告诉模型不要换一种提权或绕路重试。
4. **断网失败提示**：命令在断网的沙箱里以非零退出码失败、且没有 `network` 授权时，若输出命中下列特征，工具结果末尾附加 `<sandbox-hint reason="network-blocked">`，告诉模型可以带 `network` 申请重试；不自动重试。特征只收在 macOS Seatbelt 下实测过、或只可能来自网络被拦的报错：
   - 域名解析失败：`Could not resolve host`（curl、git）、`getaddrinfo ENOTFOUND|EAI_AGAIN`（Node）、`nodename nor servname provided`（Python 等）、Go 的 `dial tcp: lookup … no such host`、pip 的 `Failed to resolve '`。沙箱里 mDNSResponder 不可达，所有域名都解析失败。
   - 连接被拒：Node 的 `connect EPERM`、dig / nslookup 的 `bind: Operation not permitted`、`bun install` 的 `ConnectionRefused downloading`、bun fetch 的 `Is the computer able to access the url?`、gh 的 `error connecting to … check your internet connection`、Windows 的 `forbidden by its access permissions`（WSAEACCES）。
   - 不收 `Connection refused`、`Failed to connect` 和泛化的 `Operation not permitted`：本机服务没起、沙箱拒绝写文件时也会出现，误判会让模型为不是网络的问题申请提权。宁可漏判。超时（如 `npm view` 在断网时挂起）也不提示。
5. **各平台实现**：
   - macOS（Seatbelt）：在 `(deny default)` 配置里追加 `(allow network-outbound)`、`(allow network-inbound)`、`(allow network-bind)`、`(allow system-socket)`。出站规则覆盖经 mDNSResponder 的域名解析和 TCP/UDP 连接；dig、nslookup 自己绑定 UDP 端口收回包，需要 bind 与 inbound。文件规则不变，`~/Library/Keychains` 仍在拒绝列表里，所以 `network` 档读不到钥匙串，需要凭据的命令用 `unsandboxed`。
   - Windows（openvetta/codex 沙箱宿主）：预置的 `workspace-write` 策略 `network_access=false`，宿主会退到 Offline 身份。`network` 档改传 JSON 策略 `{"type":"workspace-write","network_access":true}` 并配 `--network default`；只放宽网络项，可读可写根目录与拒绝列表不变。
   - Linux（bubblewrap）：沙箱目前就不隔离网络（ADR-0175，P1-07a 未完成），为不打断 Action RPC 也没有加 `--unshare-net`。因此 Linux 上 `network` 申请直接按未申请处理，不弹审批，也不附断网提示；`unsandboxed` 照常审批。P1-07a 落地、Linux 默认断网后，`network` 档改为去掉 `--unshare-net`（等价于 `--share-net`）。
6. **无人值守与子代理**：
   - 没有人能审批的会话（未注册审批函数的 CLI print/RPC 与 IM 网关）申请提权时直接失败，结果写明「本会话无人能审批」。桌面端定时任务本就以完全访问运行（ADR-0175），参数被忽略。
   - 子代理的沙箱审批改为以父会话 id 发出，附带 `origin: { kind: "subagent", sessionId, taskName }`；桌面端权限抽屉出现在父会话里，并在正文首行写明是哪个子代理发起的。会话级授权仍缓存在发起申请的子会话上。

## 备选方案

- **只做 `network` 一档**：解决不了 `claude -p`、`gh` 这类要读钥匙串的命令，工蜂仍要整个会话切完全访问，放弃。
- **在 Seatbelt 里放行钥匙串路径，代替 `unsandboxed`**：钥匙串除了文件还要经系统安全服务访问，单放行路径不够；放开这些服务等于把所有凭据暴露给沙箱内任意命令，且无法限定到某个程序，放弃。
- **按执行模式增减工具参数**：模式切换会改变工具定义，打断提示词缓存，放弃。
- **`unsandboxed` 的会话授权覆盖所有命令**：一次批准等于切成完全访问，失去「最小范围」的意义，放弃；改为按程序认。
- **命中断网特征后自动带网络重试**：绕过审批，放弃；只提示。
- **按域名放行的出站代理**（issue 第 5 点）：需要在沙箱内注入代理、处理不认代理环境变量的工具，本次不做，列为后续。

## 后果

- 沙箱会话的默认行为不变：命令断网（Linux 除外）、读不到系统凭据。
- 模型能在单条命令上申请联网或不经沙箱运行；用户在权限抽屉看到原因、命令、目录和授权范围后决定。
- `unsandboxed` 的会话授权按程序名认，程序本身的参数不受限制：批准「本会话不经沙箱运行 claude」后，之后任何 `claude …` 命令都不再询问。
- 认不出单一程序的命令只能逐次允许，组合命令越复杂，审批越频繁。
- 手机端没有沙箱审批视图：远程控制只投影 `ask_user_question`，沙箱审批（包括原有的越界读写）都不送到手机，本次不新增。申请在桌面端权限抽屉等待审批。
- 后续：按域名放行的出站代理；P1-07a 完成后补 Linux 的 `network` 档。
