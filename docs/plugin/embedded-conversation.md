# 在插件界面里放对话

`@vetta-org/plugin-sdk` 导出一组由宿主渲染的对话组件，可以放在插件的任何界面里：整页视图、活动面板标签卡、弹层都行。消息流、工具卡片、流式动画、附件、模型选择、`/` 技能、提问与审批都和会话页是同一套，宿主改了这里跟着变。插件只决定**对着哪个会话、摆在哪、外框长什么样**。

需要权限 `conversation.embed` 与 Plugin API `^2.26.0`。用新版 `@vetta-org/plugin-vite` 构建，插件样式才不会影响嵌入的对话。

只想在独立模式的标签卡底部浮一个输入框，用 [`conversationDock`](./ui-slots.md) 更省事，不需要这里的组件和权限。

## 右侧聊天栏

```tsx
import { Conversation, ConversationComposer, ConversationMessages } from "@vetta-org/plugin-sdk";

function Page({ session }: { session: { cwd: string; sessionPath: string } | null }) {
  return (
    <div className="flex h-full">
      <main className="min-w-0 flex-1">…插件自己的内容…</main>
      <aside className="flex h-full w-[420px] flex-col">
        <Conversation session={session}>
          <ConversationMessages />
          <ConversationComposer />
        </Conversation>
      </aside>
    </div>
  );
}
```

- `ConversationMessages` 填满父容器，**父容器要有确定的高度**，否则列表没有可滚动的区域。
- `ConversationComposer` 宽度跟随父容器，最宽 768px；提问、审批和排队的消息从它上方展开，上面要留出空间，别用 `overflow-hidden` 紧贴着裁掉。
- 两个组件都必须放在 `Conversation` 里，可以只用其中一个，也可以在中间插自己的元素。

## 对着哪个会话

| `session` | 显示 |
| --- | --- |
| 省略 | 用户当前打开的会话，切换会话时跟着换。没有打开会话或打开的是团队会话时为空 |
| `{ cwd, sessionPath }` | 指定的会话，和用户当前打开的会话互不影响，同屏可以放多个 |
| `null` | 暂时没有会话，消息流与输入框都不显示 |

换会话时 `Conversation` 里的组件会重新挂载，不想丢的状态放在它外面。

整页视图通常要自己建一个会话。`activate: false` 只新建，不切走用户正在看的会话（需要 `agent.session.write`）：

```ts
const { cwd, sessionPath } = await ctx.conversation.createSession(projectCwd, { activate: false });
```

把 `cwd` 与 `sessionPath` 存进 `ctx.storage`，下次打开继续用。新会话和其他会话一样归用户管理，用户可能把它删掉；这时 `useConversationStatus()` 的 `phase` 是 `failed`，请给出「重新开始」的入口。

## 状态

`useConversationStatus()` 在 `Conversation` 里读取：

| 字段 | 说明 |
| --- | --- |
| `phase` | `none` 没有会话；`opening` 正在打开，此时已可输入；`ready`；`failed` 打不开或没有权限 |
| `error` | `failed` 时的原因 |
| `activity` | `idle`、`running`、`waiting`（等用户回答或授权）、`failed`（上一次回复出错） |
| `label` | 此刻状态的一句话，已翻译，可直接显示 |

`Conversation` 里的 `useActiveConversation()` 与 `useConversationMessages()` 读到的也是嵌入的那个会话。`ctx.conversation.*` 不在组件里，始终作用于用户当前打开的会话：**不要用 `ctx.conversation.sendPrompt` 往嵌入的会话发消息**。

## 样式

`className` 与 `style` 加在外层容器上，用来控制尺寸、边距和底色。`ConversationMessages` 的 `bubble={{ background, foreground }}` 改用户气泡颜色，缺省跟随用户设置。正文字号与间距不开放。

## 注意

- 同一个会话同时出现在会话页和插件里时，两边都会更新，但没发出去的草稿各是各的。
- 手机端的插件视图里没有对话，`phase` 恒为 `none`。
- 更旧的宿主没有这些组件，清单里写 `"pluginApiVersion": "^2.26.0"`。
