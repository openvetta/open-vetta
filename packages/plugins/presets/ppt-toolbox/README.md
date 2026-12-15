# PPT 工具箱（ppt-toolbox）

系统插件：把「要做一份 PPT」变成两个文件级动作，并在会话里给出一个能看能点的面板。

## 能力

- **`create_presentation`**：接收标题、要点、备注组成的大纲，生成 `.pptx` 并写进当前会话工作目录。
  封面自动生成，正文一页一张卡；要点数越多字号越小，超出上限的内容会被明确拒绝而不是硬塞。
  目标文件已存在时默认拒绝，只有显式传 `overwrite: true`（通常发生在用户同意之后）才覆盖。
- **`read_presentation`**：读出已有演示文稿的标题、要点和讲者备注，供 agent 改写或续写。
- **PPT 工具箱面板**（活动面板标签卡）：列出当前工作目录下的 `.pptx`，点击即用宿主预览器打开；
  空状态提供「用 AI 生成 PPT」按钮，向输入栏挂一次性生成意图，发送后 agent 就会调用 `create_presentation`。
  预览本身由同为系统插件的 `office-viewer` 提供（默认启用）；停用它时文件仍会列出，只是点击无预览可开。

## 为什么是这两个工具

生成与读取都落在**文件**上，而不是让模型在回答里描述幻灯片：用户要的是一份能打开、能改、能发给别人的稿子。
产物写在工作区而不是插件私有存储，用户可以随项目一起提交、分享和版本管理。

## 版式取舍

- 只用标题、要点、备注和一条主题色带，不嵌入图片、不指定系统字体（统一 `Calibri`，由打开端按本机替换），
  这样在 PowerPoint / Keynote / WPS 上都不会因缺字体而错版。
- 文本在写入前剥掉 XML 1.0 非法控制字符：否则 Office 打开时会提示「需要修复」。
- 输入侧硬限制：单页最多 12 条要点、最多 60 页、单条 400 字、全篇 6 万字；超限返回可重试错误，
  由模型自己收敛，而不是生成一份排版崩掉的文件。

## 跨平台

- 路径拼接按 cwd 的分隔符风格走（`C:\work` → `C:\work\deck.pptx`，`/home/me` → `/home/me/deck.pptx`），
  不硬编码 `/`；`.PPTX` 与 `.pptx` 按同一个扩展名处理（Windows 大小写不敏感）。
- 写文件走 `ctx.fs.writeFile(path, base64, "base64")`，二进制内容不经过文本编码，换行符不受平台影响。
- 拒绝 Windows 保留名（`con`、`lpt1` …）与非法字符，避免在 Windows 上生成无法创建的文件名。

## 权限

| 权限 | 用途 |
| --- | --- |
| `ui.slot.activity-tab` | 注册 PPT 工具箱面板 |
| `ui.slot.input-action` | 挂「用 AI 生成 PPT」的一次性提示词附件 |
| `agent.tools.register` / `agent.toolHandler.execute` | 注册并执行两个工具 |
| `fs.read` | 扫描工作目录、读回 `.pptx`、预览文件 |
| `fs.write` | 把生成的 `.pptx` 写进工作目录 |

## 验证

```bash
cd packages/plugins/presets/ppt-toolbox
bun run test        # 大纲校验、构建/回读往返、路径与面板纯逻辑、工具 handler
bun run check       # tsc --noEmit
bun run build       # Module Federation 产物 + .vettapkg
```
