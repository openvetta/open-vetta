# Changelog

All notable changes to `@vetta-org/theme-ui` are documented in this file.

## [Unreleased]

- 新增 `HeaderTabsView`（`./app-shell`）：放在页头左侧的切换标签，外观同活动面板独立模式。放不下时先通知右侧收起文字，再不够就横向滚动。新增入口 `./app-shell/header-crowding`，放进页头右侧的内容可用 `useHeaderCrowded` 判断该不该收起文字。
- `ProjectDetailPageView` 新增可选的 `remote`：远程项目在标题下显示主机名、连接目标与连接状态，路径改为纯文本。不传时不变。
- 文件编辑器与只读源码视图改用与文件树相同的滚动条：指针移进来才显示，靠近时变粗。`ScrollArea`、`ScrollFade` 的 `edges` 新增 `"none"`，不加渐隐遮罩；`ScrollArea` 新增 `revealOnHover`，指针移进来才显示滚动条。
- 蜂群面板的概览与留言板改用 `ScrollArea`：指针移进来才显示滚动条，靠近时变粗。
- `./plugin-ui` 新增 `ScrollArea` 与 `attachScrollbarPresence`，插件面板可以用与宿主相同的滚动条。运行时随 Desktop 0.6.83 起提供。
- `MarkdownPreviewView` 新增可选的 `documentHtml`：按文档渲染安全的 HTML 子集，图片随文字排列、点击放大；新增可选的 `onOpenFile`，接收文档里的相对链接。`#锚点` 链接会滚动到对应标题，链接不再导航宿主窗口。不传 `documentHtml` 时排版不变。

## [0.11.0] — 2026-12-30

- 新增 `BackgroundTasksSplitView` 与 `PortsSplitView`：后台任务、端口映射在宽屏下的左右布局。`BackgroundTasksTabPanelView` 新增可选的 `selectedItemKey`，并导出 `backgroundWorkItemKey`。原有视图外观不变。
- `SwarmPanelView` 够宽时并排显示各视图：880px 起概览常驻左侧，1360px 起留言板也常驻，其余视图仍用切换按钮。窄面板不变。
- 聊天页头操作移除 `ExitStandalone`：退出独立模式的入口由宿主放进菜单。

## [0.10.0] — 2026-12-30

- 活动面板拖到最宽后先停住，继续拉可以触发宿主的动作：`ActivityPanelRoot` 新增可选的 `onPullPastMax`，`ActivityPanelResizeHandle` 新增可选的 `pullHint`。`ResizeHandle` 的 `onResize` 可以返回 `false` 提前结束拖拽。不传时行为不变。
- 活动面板独立模式：新增 `StandaloneTabsView`（顶栏里的标签，可拖拽排序、横向滚动、添加与关闭）与 `ActivityStandaloneButton`；聊天页头操作新增 `ExitStandalone`。顶栏左侧内容可用 `data-header-demand` 报出完整宽度，让右侧按钮提前收进「更多」；`useHeaderCrowding` 多返回 `leftCrowded`。
- 文件面板改版：`FilesPanelView` 去掉标题，操作按钮改为悬停时浮在底部的工具条；`labels.headerTitle` 移除，新增必填的 `labels.toolbar`，传入的按钮应改用 `ButtonGroupItem`。`FileTreeView` 新增可选的 `bottomInset`。
- 文件预览顶栏精简：`FilePreviewView` 移除 `onPrev`、`onNext`、`canPrev`、`canNext` 与 `labels.prev`、`labels.next`。`FileTabContentView` 在独立模式下把预览画成无边框圆角卡片。
- 赞助展示：新增 `SponsorGridView`、`SponsoredProvidersSectionView`、`SponsoredProviderLinkRowView`；`UpdateRestartDialogView` 新增可选的 `sponsors`；`ToasterView` 的提示新增可选的 `icon` 与 `links`。
- `PresetProviderRowView` 新增必填的 `labels.getApiKey`，以及可选的 `description`、`link`、`onOpenWebsite`。
- 添加标签的菜单改用通用下拉菜单；浏览器面板没打开网页时背景透明；Markdown 的表头和代码块在不同底色上都能与内容分开。
- 要求 `@vetta-org/ui` 0.1.9。

## [0.9.1] — 2026-12-30

- `ComposerActionRowView` 的弹层改用与 `Tooltip` 同一套外观的点击气泡，尖角指向按钮，与顶栏动作一致；属性不变。

## [0.9.0] — 2026-12-29

- `StageDialogContent` 的 `artwork` 里，给排版容器（如卡片宫格）加上 `data-stage-backdrop`，点卡片之间的空白也会关闭舞台；没有标记的内容不变。
- 「运行中」的转圈统一为八辐逐格转动的 `.vetta-live-spin`（环形用 `.vetta-live-orbit`），CSS 只给静止外观，由宿主挂步进动画；移除 `@keyframes context-ring-spin`。自行宿主的应用需要像呼吸点一样为这两个类挂动画，否则转圈保持静止。
- 项目选择器里的「不指定项目」改为列表里的一张卡片：`ProjectSelectorView` 的 `options[].cwd` 可为 `null`（由调用方排在第一项），新增可选的 `options[].description`，移除 `labels.clear`。`StagePickerListView` 的 `labels.clear` 与 `clearVisible` 变为可选。
- 拖动侧边栏或活动面板更跟手：左右方向的 `ResizeHandle` 会锁住标了 `data-resize-pin="start"` 或 `"reading"` 的内容，停顿 120ms 或松手时再按真实宽度重排；期间 `<html data-resizing>` 的值为 `pinned`。消息列表与 `BottomPanelFrame` 已自带标记，没有标记的页面仍实时重排。`./layout` 新增导出 `RESIZING_ATTRIBUTE`、`RESIZING_PINNED`。
- 侧边栏底部栏可以浮在列表上方，列表从玻璃按钮后面滚过：`DefaultSidebar` 新增可选的 `bottomBarOverlay`，`ProjectsPanelView` 与 `QuickScrollOverlay` 新增可选的 `bottomInset`。`ScrollFade` 也新增 `bottomInset`：内容在浮层后面保持很淡，浮层上的字不受干扰。默认布局不变。
- `QuickScrollOverlay` 的「回到顶部」「去底部」由占一行高度的箭头条改为浮在列表两端的小按钮，鼠标移入列表时出现，不再推动列表；没有玻璃效果时带一圈细边。`ProjectsPanelView` 的列表顶部也会渐隐。属性不变。
- 命令卡片 `BashTerminal` 改版：大圆角、无外框，头部是终端图标、状态与用时，复制按钮常驻。`StatusDot` 更名为 `StatusIcon`；移除 `PendingStatus`，执行中由头部文字表示；`Meta` 改为放在 `Header` 里的一段用时，详情在悬停提示。`Root` 移除 `durationMs`，`labels` 移除 `executing`、`meta`。
- 编辑视图 `DiffPreviewView`、`AnchorEditsFallbackView`、`EditTextFallbackView` 换成与命令卡片相同的外观，新增必填的 `title` 与可选的 `titleHint`。`DiffPreviewView` 移除 `netLabel`，新增可选的 `action`；后两者移除 `textPreviewLabels`，`AnchorEditsFallbackView` 新增必填的 `emptyLabel`。
- 新增 `SwarmRecordLineView`（`./swarm`）：蜂群结束后收成的一行记录，点击打开详情。
- 展开的工作过程标题可以吸顶：`ProgressGroup` 新增 `StickyHeader`；`onToggle` 现在会收到被点击的按钮元素，供宿主保持画面位置。`CollapsePanel` 新增可选的 `instantClose`：收起很长的内容时不播动画。

## [0.8.0] — 2026-12-28

- 新增 `PreviewConsentView`（`./file-preview/PreviewConsentView`）：文件在可读范围之外时代替预览显示，说明原因并让用户点击允许。
- 新增子路径 `./sidebar/SessionStatusIcon`：会话行开头的状态图标，区分等待用户处理、运行中、已定时与普通。
- 新增 `useMenuReorder`：让菜单里的一组项可以拖动或用 Alt+↑/↓ 排序，外观由调用方决定；`MenuDropLine` 一并导出。
- 「App 引导」从通用设置移到关于页：`GeneralSettingsView` 移除 `onStartAppGuide`、`labels.startAppGuide`、`labels.startAppGuideAction` 与 `app` 分区，`AboutSettingsView` 新增必填的 `appGuideAction`。
- `SpaceEditorDialogView` 新增必填的 `nameMaxLength`；`InputField` 新增可选的 `maxLength`。
- `VettaKbd` 新增外观 `plain`：不画键帽，只有一段文字，用在菜单行尾。
- 侧边栏分段可排序：`ProjectsPanelView` 用 `sections` 取代 `projectsSection`、`defaultSection`、`archivedSection`、`showProjectsRegion`、`showDefaultRegion`。
- 「对话」分段可折叠：`DefaultConversationSectionView` 新增 `open`、`onOpenChange`、`count`、`labels.title`，移除 `filterSelect`、`headerActions`、`showNewSession`。移除 `SidebarFilterSelectView`，标签筛选改用 `ContextMenuNodes` 加 `ActiveTagChip`。
- 标签管理改用 Splash 面板：`ConversationTagEditorDialogView` 更名为 `ConversationTagEditorSplashView`，新增必填的 `open`；`labels` 移除 `cancel`、`done`，新增 `back`、`hintBack`、`hintClose`。
- 新增按状态分组的两行会话行 `StatusSessionRowView`；`DefaultSessionListView` 新增可选的 `rowHeight`。
- 菜单节点新增类型 `checkbox`：可勾选的一项，勾选后菜单不关闭。
- `SettingsMenuTriggerView` 改用 `@vetta-org/ui` 的 `GlassButton`，不再套一层按钮组。
- 工作空间不再有图标：`SpaceEditorDialogView` 移除 `icons`、`selectedIcon`、`onSelectIcon`、`labels.icon` 与类型 `SpaceEditorIconOption`，`SpacesSettingsViewItem` 移除 `icon`。
- 新增 `StatusConversationSectionView`、`SortableMenuItems` 与菜单节点类型 `sortable`；`SessionRowView` 新增 `tagColors`。
- 侧边栏「更多」改用通用 `DropdownMenu`：入口的角色由 `button` 变为 `menuitem`，菜单在按下时打开，可用 Alt+↑ / Alt+↓ 调整顺序或跨区移动。`SidebarNavMorePanel` 须放在 `DropdownMenuContent` 里，新增必填的 `onMove` 与可选文案 `labels.reorderHint`。
- `MotionSelect` 弹出的面板改用 `DropdownMenu` 的 `glass` 外观，支持方向键与首字母选择；选项的角色由 `button` 变为 `menuitemradio`，菜单在按下时打开。属性不变。

## [0.7.0] — 2026-12-25

- 项目详情页的按钮组移到页头：新增 `ProjectDetailHeaderActions`，由宿主放进页头右侧插槽；`ProjectDetailPageView` 相应移除 `activityOpen`、`exportable`、`onExport`、`onNewSession`、`onToggleActivity` 与对应的按钮文案。标题与路径吸顶，内容从下方滚过时渐隐；滚动条从标题下方开始，下方还有内容时底边渐隐。
- 新增 `FoldAway`（`./shared/FoldAway`）：收起后不渲染内容的一段，收起与展开时高度平滑变化，内容不重新挂载。
- `ThinkingBlockContent` 展开后最高 240px，超出的部分在框内滚动；导出页面仍显示全文。
- 工具组标题行更安静：去掉悬停底色与左侧留白，与正文左对齐，指到时文字变亮；`ThinkingBlockRoot` 新增 `plain`，让单独的思考行用同一样式。
- 折叠、新行撑开由 320ms 缩短到 200ms；几个字的回复与最后一批文字用最短的淡入（180ms）。
- `StreamingIndicator` 文字加大到 13px，左侧新增小头像 `BotStatusAvatar`；可选的 `activity`（`waiting`、`thinking`、`tool`、`writing`）决定它的眼神与小动作。
- 流式新文字的淡入随出字速度缩短（420ms 至 180ms），快模型不再有好几行字半透明；成块到达的文字摊到随后几拍放出。`streamingFadeMs` 接受到达速率，`StreamingReveal` 新增必填的 `fadeMs`。
- 消息流始终给滚动条留位（两侧各 10px）：内容长到满一屏、滚动条出现时，正文不再横移。
- 新增通用滚动区 `ScrollArea`（`./shared/ScrollArea`）：滚动条平时是贴边的淡细线，指到轨道上变粗变实，指针离开应用时隐藏；内容边缘渐隐时滚动条不跟着淡出，`scrollbarInsetTop`、`scrollbarInsetBottom` 可让轨道避开吸顶标题。滚动容器由别的库创建时，用 `presence-scrollbar` 类名加 `attachScrollbarPresence`（`./shared/scrollbar-presence`）；消息流用的就是这一套。`ScrollFade` 新增 `opaqueRight`。
- `AssistantMessageFold` 只用于已结束的回复：移除 `state`、`startedAt`、`waitingForFirstActivity` 与标签 `streamingFold`、`waitingFold`，进行中改用 `StreamingIndicator`。
- 进行中的思考改为与工具调用一样的折叠行：`ThinkingBlockIcon` 新增 `pending`，思考时显示转圈。移除滚动卡片 `LiveThinkingView` 及其导出路径 `./chat/LiveThinkingView`，请改用 `ThinkingBlock`。
- 流式回复更连贯：新文字按小段错开、以更宽的柔和前沿淡入；写完的段落、列表与表格随即冻结，长回复不再每次整篇重新解析。`splitStableMarkdownBlocks` 新增第二个参数 `{ paragraphs }`，传 `false` 恢复只按闭合代码围栏切分。
- 运行中的工具组：标题换字、状态图标、新增的行与展开收起都有过渡。
- 新增 `./shared/streaming-motion`：`setStreamingMotionOverride` 可固定为新效果 `smooth` 或旧效果 `classic`，默认自动选择，持续掉帧时退回 `classic`。
- `ToasterView` 的 `message` 保留换行，提示可以分行写「没做成什么」和「原因」。

## [0.6.0] — 2026-12-22

- 新增 `./swarm` 子路径（也从包根导出）：蜂群的全套展示组件，包括面板 `SwarmPanelView`、概览 `SwarmOverviewView`、留言板 `SwarmBoardView`、蜂巢图 `SwarmHiveView`、对话卡片 `SwarmTurnCardView`、工蜂回复卡 `SwarmWorkerReplyCardView`、结束与重启舞台、像素蜜蜂 `PixelBee`，以及配套的视图模型类型。
- Agent Team 与工作流已从 Vetta 删除，去掉对应导出：`TeamMemberReplyCardView`、`WorkflowFooterItemsView`、`WorkflowTabPanelView`、`DelegationNoticeView`，连同各自的类型与子路径。
- 去掉 `MessageSelectionContextMenuView` 及其类型：选区右键菜单改用通用菜单组件。
- 新增 `FileIconThemeProvider` 与 `useFileIconThemeId`（也从 `plugin-ui` 导出），文件图标可切换预设；默认图标改为 Fluent Emoji Flat。
- 新增启动提示舞台 `LaunchTipsDialogView` 与沙箱默认值组件 `ExecutionModeDefaultView`；`MotionSelect` 的选项可写 `group` 分组显示；`ScrollFade` 支持横向。
- 需要 `@vetta-org/ui` 0.1.6 及以上。
- 去掉四个早已没有对应文件、引用即报错的导出子路径：`./downloads`、`./sidebar/NotificationMessageListView`、`./sidebar/SettingsMenuAccountSection`、`./sidebar/SettingsMenuQuotaSection`。
- `SwarmPanelView` 新增可选的 `onPauseSwarm`、`onResumeSwarm`：有工蜂在忙或蜂后在思考时，底部显示「暂停」，暂停后换成「继续」；`SwarmLabels` 相应新增必填的 `pauseSwarm`、`resumeSwarm`。
- 新增 `SwarmBannerView`（与 `SwarmBannerViewProps` 一同从 `swarm` 导出）：蜂巢模式设置页顶部的像素横幅，蜜蜂是带扇翅动作的 `PixelBee`；传 `motionPaused` 暂停动效。
- 智能体档案已从 Vetta 删除，去掉只为它服务的导出：`AgentAvatarView`（连同 `AgentAvatarViewProps`、`AgentAvatarSize` 与 `./chat/AgentAvatarView` 子路径），以及 `NewSessionHeroProps.identity` 与 `NewSessionHeroIdentity`、`NewSessionHeroAvatar` 类型。新会话页欢迎区只显示问候语；覆盖了 `NewSessionHero` 的主题删掉对 `identity` 的处理即可。

## [0.5.1] — 2026-12-16

- 新增 `ExecutionRecordStageView`（与 `ExecutionRecordDetailView`、`ExecutionRecordStageViewLabels`、`ExecutionRecordStageViewProps` 一同从 `scheduler` 导出）：居中舞台查看一条执行记录的状态、跳过原因、耗时、错误与运行条件输出，输出可以复制。
- `ExecutionHistoryRecordView` 新增可选的 `hasDetails`：没有会话的记录（例如被跳过的执行）也显示打开入口。
- 渲染性能：活动面板拖动宽度时不再逐帧重渲染整个面板，页头拥挤检测合并到每帧一次，流式输出的淡入缩短，思考中的提示文字不再逐字入场；设置页侧栏与启动器设置随之调整。props 不变。
- 去掉命令面板样式里会让内部 `fixed` 定位失效的 CSS `contain`。

## [0.5.0] — 2026-12-16

- 通用设置去掉「默认沙盒状态」「链接打开方式」「系统通知」「提示音」的说明图标：`GeneralSettingsView` 去掉 `labels.sandboxDescription`、`labels.linkOpenTargetDescription`，`NotificationSettingsView` 去掉 `labels.systemNotificationsDescription`、`labels.soundNotificationsDescription`。
- 设置项与页头的说明图标改为细线版本、颜色更淡，悬停时换成实心。
- `DetailDrawer` 的嵌套浮层保护覆盖舞台浮层：详情抽屉上打开舞台时，按 Esc 或点击舞台不会再连带关闭背后的抽屉。
- `ToasterView` 新增 `look`（类型 `ToasterLook`）：`glass`（默认，深色是带背景模糊的玻璃，浅色与 `flat` 相同）或 `flat`，与提示、下拉菜单同一套外观；不同级别不再用彩色描边区分，只看图标颜色。通知正文可以选中复制。
- `CodemodeSettingsSectionView` 拆出单行组件 `CodemodeSettingRowView`（与 `CodemodeSettingRowViewProps` 一同导出），可以把 Codemode 选项单独放进别的设置分组；`badgeLabel` 改为可选，新增 `rowTitle`、`border`。
- `ProjectDetailPageView` 新增 `worktreeSection`：放在最近会话之后、项目说明之前，供 Git 项目放 worktree 管理区。
- `StorageSettingsView` 的占用分类认得 `worktrees`，有自己的颜色。
- `StorageSettingsView` 新增可选的 `autoCleanup`（类型 `StorageAutoCleanupView`，每项为 `StorageSettingSelectView`）：在概览页末尾放一组自动清理下拉设置，例如自动清理 worktree；不传时不显示。
- `ExecutionHistoryView` 的执行记录摘要被截断时，悬停可以看到全文。
- `InputField` 新增 `id`、`aria-invalid`、`aria-describedby`、`aria-errormessage`：可以绑定外部 `<label htmlFor>`，校验失败时就地标出错误。
- 服务商图标新增 `cline`。

## [0.4.0] — 2026-12-14

- `EnvironmentShellRowView`：「更改」改为打开舞台，由组件自己管理开关。去掉 `onChange`，新增 `saving`、`error`、`onRefresh`；`labels.cancel` 换成 `labels.close`；去掉 `labels.posixHint`，改由每个候选的可选字段 `hint` 给出提示。
- 设置页收敛说明图标，去掉对应的 props：`AboutSettingsView` 的 `updatesDescription` 与 `links[].description`；`ShortcutsSettingsView` 的 `shortcutActions[].description`；`PermissionsSettingsView` 的 `items[].description`；`GeneralSettingsView` 的 `labels.startAppGuideDescription`；`PetSettingsView` 的 `labels.showPetDescription`、`alwaysOnTopDescription`、`sizeDescription`、`autoModeDescription`、`actionsSectionDescription`。
- 后台任务活动面板 `BackgroundTasksTabPanelView` 重构为紧凑悬浮行并移除内联输出预览，新增 `BackgroundTaskStageView` 居中舞台以支持大输出按行虚拟滚动、超长单行分段与运行中贴底跟随；`BackgroundTasksBadgeView` 与 `SandboxGrantsBadgeView` 高度统一调整为 `h-8`。
- 外观审批收敛为单一居中舞台 `ThemeChangeApprovalView`（组合 `ActionApprovalStage`），删除重复的 `AppearanceApprovalDrawerView` 与 `AppearancePickerApprovalView`；侧边抽屉形式的 action 授权统一改为居中舞台。
- `styles.css` 中的结构切分线统一按 `--border` 的 60% 透明度绘制。

## [0.3.1] — 2026-12-10

- `MarkdownContent` 遇到超长文本（超过 40 万字符，或超过 3.2 万字符且表格超过 400 行）不再整篇解析，直接按纯文本显示，内容不丢；此前几万行的表格会把渲染主线程锁住数十秒。
- `QueueCardView` 新增可选的 `onEdit` 与 `labels.edit`：排队中的消息可以撤回修改；不传时不显示该操作。队列行与输入框上方抽屉卡片的样式随之调整。
- `SettingsSidebarView` 窄屏下图标与页头按钮组居中对齐，图标放大一档。

## [0.3.0] — 2026-12-09

- `./plugin-ui` 新增 `FileIcon`（及 `FileIconProps` 类型）：`<FileIcon name="报告.docx" />` 显示文件面板同一套文件类型图标，`name` 可带目录，`directory` 取目录图标。插件此前只能自带一套图标，列出的文件和文件面板长得不一样。图标样式由宿主提供。运行时随 Desktop 0.6.46 起提供。
- `./chat/MessageTimelineView`：会话左侧轨道的提问目录从浮层改为舞台，浮层部件 `MessageTimelinePanelPositioner`、`MessageTimelinePanel`、`MessageTimelinePanelHeader`、`MessageTimelinePanelHeading`、`MessageTimelineTitle`、`MessageTimelineCount`、`MessageTimelineClose`、`MessageTimelineBody` 已删除；新增舞台用的 `MessageTimelineSearch`、`MessageTimelineSearchInput`、`MessageTimelineEntryNumber`、`MessageTimelineEntryText`，`Entry`、`EntryPreview`、`EntryMatch`、`Empty` 换成舞台样式。标题与说明改由 `StageDialogContent` 的说明栏承担。
- `./plugin-ui` 新增 `FilePreview`（及 `FilePreviewProps` 类型）：`<FilePreview name="报告.docx" data={bytes} />` 用宿主文件面板同一套预览器内嵌显示一个文件，文档、表格、PDF、图片、文本走宿主已注册的预览，不支持的格式显示宿主的「无法预览」。插件此前只能 `previewFile` 打开全屏浮层，或者自己再实现一遍各格式预览。内容由插件读好交进来，宿主不替插件读盘。`./file-preview` 同时导出宿主侧的 `HostFilePreviewProvider` 与 `HostFilePreviewRenderer`。运行时随 Desktop 0.6.46 起提供；旧宿主上该导出为 `undefined`。
- `./plugin-ui` 新增 `Markdown`（及 `MarkdownProps` 类型）：`<Markdown text={...} />` 用宿主自己的渲染器渲染，规则与聊天区一致（代码高亮、公式、Mermaid、文件徽标、链接处理），插件不必再自带 `react-markdown`。可选 `cwd`（相对文件链接的基准目录，缺省为当前会话项目）、`isStreamingTail`、`className`。`./markdown` 同时导出宿主侧的 `HostMarkdownProvider` 与 `HostMarkdownRenderer`。运行时随 Desktop 0.6.46 起提供；旧宿主上该导出为 `undefined`，插件需声明最低宿主版本。
- `./settings` 设置页改版，以下是类型层面的不兼容，因此升到 0.3.0：子页标题与说明改由页头承担，`SettingsPageShellView` 去掉 `title` / `description` / `headerAction`，`ShortcutsSettingsView`、`SpacesSettingsView`、`AppshotSettingsView`、`EnvironmentSettingsView`、`PetSettingsView` 去掉各自的标题、副标题、右上操作与 `aiAssistSlot`；`SettingsSidebarView` 的 `tabs` / `title` 换成按用途分组的 `groups`（`SettingsSidebarGroup`），条目可带 `iconBackgroundClass`；`ArchivedProjectsSettingsView` 改为多选模式（`selecting`），批量操作移出视图；`SpacesSettingsView` 的说明改为页头教程舞台（`guideOpen` / `onGuideOpenChange`）。
- `./settings` 新增 `NotificationSoundStage`（通知提示音挑选舞台）、`SettingDescriptionHint`（说明收进 info 图标）、`settingRowDividerClass`、`settingsChildIconBackground`。
- `PageHeaderContent` 支持 `@vetta-org/theme-sdk` 0.3.0 的 `titleInfo`，标题旁显示 info 图标；活动面板与页签栏改用新的 `panel` 颜色变量，`styles.css` 同时登记 `--color-panel` 与 `--color-settings-icon-1`…`8`。
- `SplashPanel` 的蒙层在窗口顶部拖拽区也能点击关闭。
- 依赖改为 `@vetta-org/theme-sdk` `^0.3.0`、`@vetta-org/ui` `^0.1.4`。

## [0.2.2] — 2026-12-07

- `./plugin-ui` 新增 `StageChoiceCard`（及 `StageChoiceCardProps` 类型）：新会话页选项目、选智能体同款的舞台选择卡，深一档底色，选中时隔一圈底色描蓝边。`role` 取 `option`（缺省）或 `radio`，内容与排版由调用方决定。运行时随 Desktop 0.6.42 起提供。
- `StageDialogContent` 新增可选 `toolbar`（及 `StageToolbarAction` 类型）：右上角关闭按钮左侧的一排圆形图标入口，每项 `{ key, icon, label, onClick }`，用于「去设置」这类离开舞台的快捷入口。旧宿主忽略这个属性。运行时随 Desktop 0.6.42 起提供。
- `./plugin-ui` 新增 `ScrollFade`（及 `ScrollFadeProps` 类型）：边缘随滚动渐隐的滚动容器，舞台上的长列表用它代替滚动条。运行时随 Desktop 0.6.42 起提供。

## [0.2.1] — 2026-12-03

- `./plugin-ui` 新增 `StageDialogContent`（及 `StageDialogContentProps` 类型）：宿主「制作小票」「应用图标」同款的全屏舞台浮层开放给插件，外层搭配 `@vetta-org/ui` 的 `Dialog` 使用。运行时随 Desktop 0.6.39 起提供。
- `StageDialogContent` 的 `children` 改为可选：不传时只展示 `artwork`，不留右侧说明列。
- `StageDialogContent` 新增可选 `closeLabel`：传入后在窗口右上角显示圆形关闭按钮（已避开 Windows 窗口控制按钮），文字用作提示与读屏名称；不传时不显示。
- `SegmentedControl` 换外观：去掉灰色底槽与描边，各项平铺，选中项垫一枚圆角胶囊（`secondary` 底色），计数改为小胶囊。API 不变，单项高度为 28px。
- `ResizeHandle` 新增 `onReset`（双击把手触发），`ActivityPanelRoot` 新增 `onResizeReset` 并接到面板分隔条上：宿主据此实现「双击分隔条恢复默认宽度」。两者都是可选的，不传时行为不变。

## [0.2.0] — 2026-11-27

> 升到 0.2.0：下面「Removed」里的导出已删除，依赖改为 `@vetta-org/ui` `^0.1.2`、`@vetta-org/theme-sdk` `^0.2.0`。

### Removed

- 成就功能下线：`./plugin-ui` 与 `./settings` 删去 `AchievementCurtains`、`AchievementTitle`、`AchievementPromotionBadge3D`、`AchievementPromotionConfetti` 及成就设置、晋升弹窗、导航按钮等视图和相应类型，同时去掉 `three`、`canvas-confetti` 依赖。宿主从 Desktop 0.6.20 起已不提供这些组件，仍在用的插件需要删掉相关界面。
- `./settings` 删去桌宠气泡样式选项（`PetBubbleStyleOptionView`、`PetBubbleStylePreviewView`）与快捷面板设置（`QuickPanelOptionView`、`QuickPanelSettingsSectionView`），对应功能已移除。

### Added

- `./plugin-ui` 新增 `SegmentedControl`（及 `SegmentedControlItem` / `SegmentedControlProps` 类型）：宿主设置页、能力页同款的分段控件开放给插件，选项可带中性计数 `count`（灰字，0 不显示），与红色未读徽标 `badge` 分开。运行时随 Desktop 0.6.21 起提供。

## [0.1.2] — 2026-11-20

### Added

- `./plugin-ui` 新增 `VettaKbd`（及 `VettaKbdProps` / `VettaKbdSize` / `VettaKbdKey` / `VettaKbdPlatform` 类型）：插件可以把快捷键绑定渲染成宿主同款浮雕键帽，平台符号由组件自己处理，插件不必自己维护 ⌘ / Ctrl 映射。按「只开放组件」的约定，键位解析函数（`resolveKbdKeys` / `describeKbdKeys`）仍在 `./shared`，不进插件合同。
- `./plugin-ui` 新增 `MotionSelect`、`SettingSection`、`SettingRow`、`SettingHeading`（及相应类型）：设置页同款的下拉与设置项卡片开放给插件，与已有的模型选择器视图一样是纯展示组件。
- 新增 `./markdown` 公开入口：局部 Markdown definition、remark/rehype 与元素扩展，以及可组合的 `CodeBlock`。Chat 与活动面板预览共享扩展定义，原 `chat/TextBlockView` 保留转导出。
- 流式 Markdown 只把已经闭合的代码围栏冻成稳定块，后续 token 只重跑尾块；空行不再拆段，避免把松散列表和缩进代码拆进多个文档。代码高亮在围栏仍在增长或滚出视口时改为等宽纯文本，避免热路径反复跑 Shiki。
- `MessageFeed.VirtualList` 开放 `totalListHeightChanged` 事件，宿主可以在动态消息完成测量后维护自己的滚动锚点策略。
- `./shared` 新增 `VettaKbd`：把 `"mod+shift+k"` 这类快捷键串渲染成浮雕键帽（与应用快照键盘预览同一套键帽阴影），`mod` / `ctrl` / `alt` 等 token 按平台取值——macOS 用 ⌘ ⌥ ⌃ ⇧ ⏎ ⎋ 等硬件符号，Windows/Linux 用单词；单个键位也可写成 `{ mac, windows, linux }` 对象表达分系统文案。键面用前景色叠层而非固定底色，放在 card、muted 字段或 popover 菜单上都看得出凸起。

### Changed

- `ShortcutRecorderView` 不再接收 `formatShortcut`：绑定值改由 `VettaKbd` 渲染成键帽，宿主只需提供 `eventToShortcut`。触发器外观改为与设置页下拉（`SELECT_TRIGGER_CLASS`）同皮：无可见边框、`bg-muted` 底、悬停 `bg-accent`。
- 思考中卡片的入场改为 CSS grid 过渡
- 文件树改为按行高虚拟化：只挂载可见文件行，框选按几何命中，滚出视口的文件仍能被选中；重命名、拖拽和目录展开顺序与原来一致。选中后的拖拽快照按行与选区记忆，目录刷新时不再重建无关条目。
- `SidebarPanel` 新增 `panelRef`，`SidebarModel` 新增 `setPanelRef`：宿主在拖拽宽度时直接往面板元素写 `style.width`，`width` 作为 committed 值只在松手时由 React 写回。左栏占位仍用 committed 值，因此拖拽期主内容区不重排。
- `SidebarDock` 改为抽屉式过渡并新增必填 `width`（px，与侧边栏面板宽度同源）：占位宽度在切换瞬间落到终值、不参与过渡，面板脱离占位盒子用 `transform` 滑动，主内容区因此只重排一次；子树挂过一次不再随收起卸载，收起态带 `inert` + `aria-hidden`（也是「左栏不在位」的样式钩子）。宿主需传入 `width`，并把依赖「收起时左栏节点不存在」的选择器改为按 `inert` 判定。
- `MessageFeed.VirtualList.children` 改为单一逐项渲染函数，不再接受声明式 List/Footer 子元素；Footer 在同一 Root 中正常组合并 Portal 到虚拟列表末尾。外部消费者需按 Desktop 的消息列表扩展指南迁移。
- 为 Footer Portal 声明 ReactDOM 19 peer dependency。

## [0.1.1] — 2026-09-14

### Fixed

- 依赖 `@vetta-org/theme-sdk` 与 `@vetta-org/ui` 改用 registry semver。0.1.0 把它们以
  `workspace:*` 发了出去，而那是 bun/pnpm 的协议、npm 不认，导致该版本在任何地方都装不上。
  仓库内仍解析到本地包（版本匹配），行为不变。

## [0.1.0] — 2026-09-14

首次发布到 npm。此前只作为 workspace 包在仓库内引用，但官方能力市场里的 shimo 插件依赖它，
没有它该插件在任何干净环境都装不上。

宿主成品 UI。其中 `./plugin-ui` 是**有意收窄**的插件面：插件通过 Module Federation 共享宿主的同一份实例，npm 依赖只用于编译期类型。

### Changed

- 包名由 `@vetta/theme-ui` 改为 `@vetta-org/theme-ui`：`@vetta` scope 不属于本账号，公开包统一
  发在 `@vetta-org` 下（与 plugin-sdk / plugin-vite / plugin-cli / ui 一致）。
