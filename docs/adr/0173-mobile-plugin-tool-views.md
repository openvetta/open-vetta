---
status: accepted
---

# 手机端在 WebView 里渲染插件的工具调用视图

插件用 `registerToolCallSlot` 把自己的工具调用行换成一个 React 组件（`vetta-generative-ui` 的表单、图表、`render_html`）。这个组件只在桌面渲染进程里挂得上：它经 Module Federation 与宿主共享 `react`、`@vetta-org/ui`、`@vetta-org/plugin-sdk` 的单例，手机端原生的 SwiftUI / Compose 跑不了它。于是手机上同一条消息只剩一张写着 `render_ui` 的普通工具卡片，展开是被截到 1200 字的 JSON（openvetta/open-vetta#97）。

写下本决定时，内置插件没有用这个槽的（chart-renderer 已移到市场），用它的全是第三方插件，改不了也不该改。此后 `vetta-ui-design` 用它显示 `vetd_create` 的设计卡片，但声明了 `foldable`：可折叠的视图不进手机端的视图清单，手机上仍是普通工具行。

## 决定

手机端在 WebView 里运行一个**插件视图宿主**页面，原样加载插件的 Module Federation 包，激活插件、拿到它注册的工具调用组件，再用和桌面相同的 props 渲染。插件不需要任何改动。

宿主页面和插件文件都由桌面端经远程连接提供，手机按版本缓存。宿主页面跟桌面版本走，不打进 App：插件是对着桌面的共享模块构建的，宿主页面用的必须是同一份 React、SDK、UI 组件，否则 App 与桌面版本错开时共享模块就对不上。

插件在手机上**只渲染**。工具、系统提示、各类注册都仍归桌面端那份已激活的插件；手机页面里的 `ctx` 只认识渲染需要的少数调用，其中要读写插件数据的转发给桌面端那份插件真实的 `ctx` 执行，权限检查也由它做，桌面端不另写一套。

### 组成

| 部分 | 位置 | 职责 |
| --- | --- | --- |
| 插件视图宿主 | `apps/desktop/src/plugin-view-host/`，构建到 `dist/plugin-view-host/` | 共享模块、主题样式、只渲染 `ctx`、与原生的消息桥 |
| 视图清单 | 渲染进程把 `pluginToolCallSlotsAtom` 的 `{ toolName, pluginId }` 报给主进程 | 主进程合上插件清单，回答 `plugin.views` |
| 文件 | 主进程 | 分块读宿主页面和插件目录里的文件 |
| 插件调用 | 主进程转给渲染进程，渲染进程调插件真实的 `ctx` | `plugin.call` |
| 手机端 | iOS `WKWebView` + `WKURLSchemeHandler`；Android `WebView` + `shouldInterceptRequest` | 加载、缓存、桥接、高度跟随 |

### 远程协议

桌面端在能力位里声明 `pluginViews: true`，手机只在看到它时发下面的请求。

```ts
// plugin.views（无参数）→ RemotePluginViews
interface RemotePluginViews {
	/** 宿主页面构建的指纹（index.html 的内容哈希）。手机按它缓存宿主文件。 */
	readonly hostVersion: string;
	readonly views: readonly RemotePluginView[];
}
interface RemotePluginView {
	readonly toolName: string;
	readonly plugin: RemotePluginBundle;
}
interface RemotePluginBundle {
	readonly id: string;
	readonly version: string;
	/** 不透明的缓存键：安装的插件等于 version，开发链接的插件带上重载令牌。 */
	readonly revision: string;
	readonly remoteName: string;
	readonly expose: string;
	/** 插件目录内的相对路径，如 "dist/mf-manifest.json"。 */
	readonly entry: string;
	readonly styles: readonly string[];
	/** 语言代码 → 插件目录内的相对路径，如 { en: "locales/en.json" }。 */
	readonly locales: Readonly<Record<string, string>>;
	readonly defaultLocale: string;
	readonly permissions: readonly string[];
}
```

桌面端视图清单变化时（插件启用、停用、升级），只对问过 `plugin.views` 的手机推同名事件，载荷同上。已发布的手机 App 不认识这个事件名，收到会判协议违规并断链；它们从不发 `plugin.views` 请求，所以不会收到，事件日志里也不会有它，重连重放同样安全。手机下线后要重新问一次才会再收到推送。宿主页面没构建出来时（`hostVersion` 为 `"unavailable"`），`views` 为空，手机直接显示普通工具卡片，不会等到超时。

```ts
// plugin.asset → RemotePluginAssetChunk
// 不带 pluginId 读宿主页面，revision 填 hostVersion；带 pluginId 读该插件目录，revision 填插件的 revision。
// revision 与当前不符答 file_changed，手机重新取 plugin.views。
interface RemotePluginAssetRequest {
	readonly pluginId?: string;
	readonly revision: string;
	readonly path: string;
	readonly offset?: number;
	readonly length?: number; // 同 file.read：默认且至多 REMOTE_FILE_CHUNK_BYTES，手机在 P2P 上传更小的值
}
interface RemotePluginAssetChunk {
	readonly data: string; // base64，至多 REMOTE_FILE_CHUNK_BYTES
	readonly offset: number;
	readonly size: number; // 文件总字节数
	readonly mimeType: string;
}
```

路径只能落在宿主目录或该插件目录内，`..`、绝对路径、符号链接出界都答 `not_found`。读插件文件还要再收窄：开发链接的插件目录就是开发者的项目（含 `.env`、`.git`），所以只放行入口文件所在目录及其下的文件、清单里 `styles` 列的文件、`locales/*.json`，其余答 `not_found`。入口在插件根目录时，不放行整个根目录，只放行上述列出的文件。宿主目录是我们自己的构建产物，不受此限。

```ts
// tool.call（会话内请求，带 sessionId）→ RemoteToolCall
// 事件和历史里的参数只是预览；render_ui 的参数就是整份视图，必须取全文。
interface RemoteToolCall {
	readonly toolCallId: string;
	readonly toolName: string;
	readonly args: string; // 完整参数的 JSON 文本
	readonly result?: string;
	readonly isError?: boolean;
}
```

参数与结果合计超过 `REMOTE_MAX_TOOL_RESULT_CHARS` 答 `too_large`。

```ts
// plugin.call → { result: unknown }
interface RemotePluginCallRequest {
	readonly pluginId: string;
	readonly method: "storage.list" | "storage.readFile" | "storage.writeFile";
	readonly args: readonly unknown[];
}
```

只开放这三个。`pluginId` 必须是当前视图清单里有视图的插件，否则答 `not_found`。插件没在桌面端激活答 `busy`（可重试），方法不在清单里答 `invalid_frame`，插件真实 `ctx` 抛出的权限错误原样带回。

发消息不走 `plugin.call`。`conversation.sendPrompt` 由手机按用户自己发消息的路径发到当前会话：手机上点了表单提交，就是手机用户发了这条消息，不能发到桌面此刻打开的别的会话里。

### 宿主页面与原生之间的消息

页面发给原生：iOS 用 `window.webkit.messageHandlers.vettaHost.postMessage(message)`，Android 用 `window.VettaHostAndroid.postMessage(JSON.stringify(message))`。原生发给页面：执行 `window.__vettaHost.receive(message)`。

```ts
type NativeToPage =
	| {
			type: "render";
			view: RemotePluginBundle;
			toolCall: {
				toolCallId: string;
				toolName: string;
				args: Record<string, unknown>;
				status: "pending" | "success" | "error" | "cancelled";
				result?: string;
				isError?: boolean;
			};
			locale: string; // "zh" | "en"
			mode: "light" | "dark";
	  }
	| { type: "reply"; id: string; ok: true; value: unknown }
	| { type: "reply"; id: string; ok: false; error: { message: string } };

type PageToNative =
	| { type: "ready" }
	| { type: "size"; height: number } // CSS 像素
	| { type: "call"; id: string; pluginId: string; method: string; args: unknown[] }
	| { type: "sendPrompt"; id: string; text: string } // 回复 SendPromptResult
	| { type: "notify"; message: string; variant?: "info" | "success" | "warning" | "error" }
	| { type: "failed"; message: string };
```

`render` 可以重复发：状态变化、深浅色切换、语言切换都只重发 props，插件只激活一次。

### URL 布局

页面和插件文件同源，ES 模块与 `fetch` 才不受跨源限制。

| 文件 | URL 路径 |
| --- | --- |
| 宿主页面 | `/host/<hostVersion>/index.html` 及其相对资源 |
| 插件文件 | `/plugins/<pluginId>/<revision>/<path>` |

iOS 的源是 `vetta-view://app`，Android 是 `https://vetta-view.local`。原生拦截这两类路径，先查磁盘缓存，没有就用 `plugin.asset` 分块取回、落盘再返回，同一路径的并发请求合并成一次。

### 只渲染的 `ctx`

- `ui.registerToolCallSlot`：收下组件，按 `toolName` 记住。
- 其余 `register*`、`on*`、`subscribe*`：返回空的 `Disposable`。
- `storage.list` / `readFile` / `writeFile`：经消息桥转成 `plugin.call`。
- `conversation.sendPrompt`：经消息桥交给原生。
- `ui.notify`：经消息桥交给原生，原生可以只记日志。
- `plugin`、`permissions`：取自 `RemotePluginBundle`。
- 其他方法：返回被拒绝的 Promise，错误写明「手机上不可用」，插件按自己的失败路径处理。

SDK 的宿主桥（`__setPluginHostBridge`）由页面实现：语言取自 `render`，当前会话只给出 id，消息列表为空，模型选择器渲染为空。

### 手机端怎么显示

- 工具名在视图清单里、桌面声明了 `pluginViews`：显示插件视图卡片。生成中显示占位；完成后取 `tool.call`，挂上 WebView。
- 加载或渲染失败（离线、文件取不回、插件抛错）：卡片改成说明「这个视图暂时无法在手机上显示」，可展开看原始参数和结果。
- 桌面没声明 `pluginViews`：保持现在的工具卡片。
- WebView 的高度跟随页面报的 `size`，按 `toolCallId` 记住，列表回收后重建不跳动。

## 考虑过的其他做法

- **桌面离屏渲染，截图或 DOM 快照发给手机**：手机不用跑插件，但只能看，表单和快捷回复全部失效；桌面还要按手机宽度和主题重新渲染一遍。
- **手机端为 `render_ui` 写原生渲染器**：体验最好，但绑死了插件内部的视图格式，插件一升级就要跟着改，其他插件也得各写一套。
- **宿主页面打进 App**：省掉一次下载，但 App 与桌面版本不同步时共享模块会错开。
- **主进程直接按插件 id 读写存储**：不经渲染进程，但权限与会话归属要在主进程再实现一遍，和插件真实 `ctx` 的行为容易分叉。

## 后果

- 第三方插件的工具调用视图在手机上与桌面一致，可交互，插件零改动。
- 首次打开某个插件的视图要从桌面下载宿主页面和插件文件（`vetta-generative-ui` 约 1 MB），之后走缓存，换版本才重新下载。
- 插件按桌面宽度设计，窄屏上可能显得挤；悬停交互在触屏上没有对应。
- 插件代码在手机 WebView 里运行，页面能碰到的只有消息桥；手机能触发的插件调用只有上面三个存储方法和发消息。
- 视图清单来自桌面渲染进程，桌面窗口没有完成插件激活时清单为空，手机显示普通工具卡片。
