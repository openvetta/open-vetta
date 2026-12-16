# 发布说明（Release Notes）

每个桌面端版本一个文件，命名为 `v<major>.<minor>.<patch>.md`，例如 `v0.6.14.md`；
版本号以 `apps/desktop/package.json` 的 `version` 为准。
`desktop-release` 工作流发布 GitHub Release 时直接把对应文件作为 Release 正文，
同时它会被打进安装包，用户在应用内「本版本功能」里读到的也是同一份内容。

所以这份文件**只有一个读者：用户**。规则也只在这里维护一份，其他文档只做指引。

## 什么时候写

**发版当天一次成稿，不在开发过程中逐条追加。**

开发期的记录留在该留的地方：commit 标题与正文（为什么改）、PR 模板里的
「What users will see」、ADR。发版前按这些原料一次性写出整版说明，才能合并同类、
按用户看到的区域归组、把内部术语换成用户语言；逐条追写只会得到流水账。

开发期要做的（开发者与 Agent 都适用）：

- commit 标题概括单一变更，正文写清「为什么」。
- PR 按模板填写「What users will see」与 Surface area。新增、修正、改动用户可感知的行为，
  以及合并 PR、关闭 issue，都要能在 commit 正文或 PR 里读到一句用户语言，不能只留
  `fix: 修一下` 这类标题。
- 破坏性变更、需要用户动手的迁移（重新登录、配置迁移、旧项目要重开）在 PR 里显式标注，
  发版时进「升级注意」。
- 动说明文件前先用 `--status` 看状态标记，只有 `unreleased` 能写（见下文「发布状态标记」）。

开新版本时 `release-version.mjs --start-next` 会建好带结构与 Footer 的空骨架，
定稿门禁会拦住没写条目的版本，所以「先空着」不会漏。

## 结构

```md
# Vetta 0.6.14
<!-- release-status: unreleased -->

## English

### New

- Plugins can now reuse the host's keycaps: the same keycap rendering as Settings, with ⌘ on macOS and Ctrl on Windows.

### Improvements

- Settings → Shortcuts now shows one raised keycap per key.

## 中文

### 新增

- 插件可以复用宿主的快捷键键帽：与设置页同一套质感，macOS 显示 ⌘、Windows 显示 Ctrl。

### 改进

- 设置 → 快捷键改为一键一枚的浮雕键帽。

**Full Changelog**: https://github.com/openvetta/open-vetta/compare/v0.6.13...v0.6.14
```

- 英文在上、中文在下，两段的条数与顺序一一对应。
- 允许的小节：`New` / `Improvements` / `Fixes`，对应 `新增` / `改进` / `修复`。
  有破坏性变更或用户需要动手的（重新登录、迁移配置、旧项目要重开）再加
  `Upgrade notes` / `升级注意`，没有就不写。
- 标题下面那行 `<!-- release-status: ... -->` 由脚本维护，见下文。
- 文末 `**Full Changelog**` 必须指向上一版到本版：GitHub 上它就是「本次全部改动」的入口。

## 怎么写

- **一条只讲用户看得见的一处变化**：现象、收益、代价。不写实现、不写文件名。
- **按用户看到的区域合并**：同一块界面上的几处调整写成一条，而不是一个 commit 一条。
- **判据是「用户会不会注意到」**：重构、测试、依赖升级、文档、内部工具一律不写。
  整个版本确实没有可见变化时，两段各写一句「本次只包含内部改进，界面没有可见变化」。
- 上限：每段 6 条；单条中文 90 字、英文 240 字符。超了说明还在写开发日志，先合并。配图不算条目，见下文「配图」。
- 不出现文件路径、代码标识符、`#123` 这类编号，也不出现「重构 / 单测 / 守卫」等内部词。
  关联 PR 与 issue 放在 Release 之外的说明或 Footer 里。

## 配图（可选）

默认不带图。发版时用户给了介绍图（常见是中英各一张），才按用户说的位置插进去。

```md
## 中文

![Vetta 0.6.34 本版介绍](https://github.com/openvetta/open-vetta/releases/download/v0.6.34/whats-new-zh.webp)

### 新增
```

- **放在哪**：图片只当 GitHub Release 附件，不进仓库、不进安装包。本地暂存在
  `.github/release-notes/images/v<版本>/`（已 gitignore），发版后由
  `release-notes.mjs --upload-images` 上传。地址按 tag 与文件名确定，写说明时就能定下来。
- **写在哪**：单独一行，放在 `## English` / `## 中文` 段内任意位置（段首、某个小节前、条目之间）。
  中文段放中文图、英文段放英文图；只有一张通用图就两段都引用同一个文件。
- **格式**：转成 WebP（截图、像素风用 `cwebp -lossless -z 9`，照片用 `cwebp -q 85`），单张不超过 1MB；
  `![说明](地址)` 的说明文字必填。每段最多 3 张。
- **加载不出来就当没图**：离线、网络打不开 GitHub、刚发版附件还没传上时，应用里整张图不显示、
  不留空白，所以正文必须不看图也能读懂，图只做锦上添花。
- 改版本号（`--retarget`）时，图片地址与本地暂存目录跟着一起改。

## 开发流水放哪

| 想看什么 | 去哪看 |
| --- | --- |
| 这次改了什么、为什么 | commit 标题与正文、PR 描述里的「What users will see」 |
| 本版全部改动清单 | Release 底部的 `Full Changelog`（GitHub 自动对比两个 tag） |
| 起草素材（一次取全） | `node scripts/release/collect-release-commits.mjs` |
| 是否漏写了用户可见的变化 | 起草时逐条对账：每个 commit 对应哪一条说明，或判定为内部改动；这张表给发版的人看，不进正文 |

## 门禁

| 命令 | 作用 |
| --- | --- |
| `node scripts/release/release-notes.mjs --check` | 定稿门禁：双语两段、条数、长度、内部术语、占位文字、Footer 指向。发布流水线的 quality 阶段跑的就是它 |
| `node scripts/release/release-notes.mjs --status` | 查看当前版本是 `unreleased` 还是 `released` |
| `node scripts/release/release-notes.mjs --images` | 核对说明引用的配图在本地都有、体积合规（预检也会查） |
| `node scripts/release/release-notes.mjs --upload-images` | Release 建好后上传配图并确认地址能打开；没配图时什么都不做 |
| `node scripts/release/release-notes.mjs --mark-released` | 发版完成后标为已发布（默认今天） |
| `node scripts/release/collect-release-commits.mjs` | 列出上一版到 HEAD 的提交、动机与触及区域，起草用 |
| `node scripts/release/release-preflight.mjs` | 打 tag 前预检，在合并好的 main 上运行，含说明定稿与上一版核对 |
| `node scripts/release/release-version.mjs --start-next [patch\|minor\|major\|x.y.z]` | 开下一个版本：改 `package.json`、`bun.lock`，按模板新建说明骨架 |
| `node scripts/release/release-version.mjs --retarget x.y.z` | 开发中途改这一版的版本号，已有条目与 Footer 原样带过去 |

## 发布状态标记

标题下一行是一条 HTML 注释，在 Release 页面与应用内都不显示：

```
# Vetta 0.6.14
<!-- release-status: unreleased -->
```

- `unreleased`：开发中，可以往里写条目，也只有这个状态能打 tag 发布。
- `released YYYY-MM-DD`：已发布，不能再写条目，也不能再发一次。
- 没有标记：0.5.69 之前的旧文件，按已发布处理。

标记由脚本维护，不要手改。

## 应用内怎么显示

应用读同一个文件，只显示界面语言对应的那一段，并去掉标题、状态标记与
`Full Changelog` 行（`apps/desktop/src/shared/release-note-language.ts`）。
0.6.13 之前的单语说明原样显示。

## 历史

历史版本（0.5.48 及更早）的记录留在 `apps/desktop/CHANGELOG.md`，该文件自 0.5.58 起冻结。
已发布的版本说明不再修改；发现写错，另起一条修订说明。
