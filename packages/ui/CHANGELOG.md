# Changelog

All notable changes to `@vetta-org/ui` are documented in this file.

## [Unreleased]

## [0.1.9] — 2026-12-30

### Added

- `./glass-button` 导出 `glassButtonSurfaceClass`：给没法直接用 `GlassButton` 的控件画成同一块材质。

## [0.1.8] — 2026-12-30

### Added

- `SessionTopPopoverContent` 新增可选的 `side`（默认 `bottom`），输入栏动作用它向上弹出同一款气泡。

## [0.1.7] — 2026-12-28

### Added

- `DropdownMenuRadioItem` 新增 `indicatorSide`：`start` 把选中标记放到左侧一列，右侧留给快捷键。默认仍贴右。
- 新增 `./glass-button` 子路径：`GlassButton`，单颗的玻璃按钮，`variant`（`glass` / `flat` / `ghost`）与 `ButtonGroup` 同一套外观；有文字是胶囊，纯图标是 28px 正圆，可带右侧附加图标。只从子路径导出，不进包根入口，插件运行时不提供。
- 新增 `./floating-panel` 子路径：`FloatingPanel` 与 `FloatingPanelButton`，与 `DropdownMenu` 同一块面（`variant` 取 `glass` / `flat`），由调用方自己定位，用于选区旁的操作条、可拖动的小窗。只从子路径导出，不进包根入口，插件运行时不提供。`DropdownMenu` 外观不变。

## [0.1.6] — 2026-12-22

### Changed

- `SessionTopItem` 的气泡模式（`popoverContent`）改用与 `Tooltip` 同一套外观的点击气泡（`PopoverBubbleContent`）：带指向按钮的尖角，向下弹出、放不下时翻到上方，底色不透明（深色保留玻璃的投影与内阴影）。行为仍是点击浮层（可输入、可嵌套下拉与对话框），props 不变；`popoverClassName` 作用于气泡内的内容区（默认 `p-2.5`，滚动也在这一层）。插件顶栏动作的 `popover` 随宿主一起换外观，插件无需改动。
- `DialogFooter` 去掉顶部分割线。

### Added

- `TooltipContent` 与 `PopoverBubbleContent` 新增可选的 `surfaceOpacity`（0–1）：调高深色 `glass` 底色的不透明度，浅色与 `flat` 不受影响。
- `./session-top-item` 子路径新增 `SessionTopPopoverContent`（及 `SessionTopPopoverContentProps` / `SessionTopPopoverSize` 类型）：顶栏动作的点击气泡，`size` 取 `sm` / `md` / `lg` 宽度档位，供宿主在顶栏与收纳托盘共用。只从子路径导出，不进包根入口，插件运行时不提供。

## [0.1.5] — 2026-12-16

### Added

- 新增 `DropdownMenuCheckboxItem`：下拉菜单里的多选项，选中标记与 `DropdownMenuRadioItem` 一致；`trailing` 放贴右的附加信息（如数量），选中标记会让到它左边。默认选中后菜单会关闭，要连续勾选时在 `onSelect` 里 `preventDefault()`。插件里的运行时随 Desktop 0.6.50 起提供。
- `DropdownMenuContent` / `DropdownMenuSubContent` 新增 `variant`（类型 `DropdownMenuVariant`）：`glass`（默认，深色是带背景模糊的玻璃，浅色与 `flat` 相同）或 `flat`（实色底加细边）。子菜单默认跟随父菜单。Desktop 在 Windows / Linux 上把 `glass` 按 `flat` 画。插件里的运行时随 Desktop 0.6.50 起提供。
- `DropdownMenuRadioItem` 支持 `asChild`：只提供单选行为与键盘导航，外观由子元素决定，例如把一组单选画成菜单里横排的 `ButtonGroup`。插件里的运行时随 Desktop 0.6.50 起提供。

### Changed

- `DropdownMenu` 换了外观：行更矮（28px）、圆角和内边距收小，高亮项用前景色叠加（不再用 `accent`，部分主题下它比菜单底色还暗），分隔线改淡，两端与文字对齐、不再通栏；子菜单紧贴触发项展开。放不下时在菜单内滚动，不再被窗口边缘裁掉。默认外观是 `glass`。原有 props 不变；自己给菜单项写过 `px-*` / `py-*` 的地方建议去掉，跟随默认值。插件里的运行时随 Desktop 0.6.50 起跟随。
- 包声明 `sideEffects: ["**/*.css"]`：除样式表外都可以被打包工具摇树，只用到几个组件时不再把整个包打进去。
- `Button` 与 `Switch` 的过渡只作用于颜色、边框、透明度（`Button` 另含位移），不再是 `transition-all`，尺寸与布局变化不再跟着做动画。

## [0.1.4] — 2026-12-09

### Changed

- `Tooltip` 与 `PopoverBubbleContent` 的 `glass` 外观在浅色下改为与 `flat` 相同：实色底，不加投影和背景模糊，只留一圈细边；深色不变。与 `ButtonGroup` 的 `glass` 同一个约定，props 与类型不变。插件里的运行时随 Desktop 0.6.46 起跟随。

## [0.1.3] — 2026-12-07

### Added

- 新增通用悬停提示 `Tooltip`（及 `TooltipProps` / `TooltipApi` / `TooltipShape` / `TooltipVariant` 类型，另有子路径 `./tooltip`）：圆角矩形加指向触发器的小尖角，外观参数与 `ButtonGroup` 同一套（`shape` / `variant` / `blur`）。默认从上方弹出、放不下时翻到下方；按下触发器立即收起、不随键盘焦点弹出，避免点按钮或关闭浮层时闪一下；指针可以移进气泡，停在上面就不收起，`content` 写成函数可拿到 `close`，用来放可点的入口。插件里的运行时随 Desktop 0.6.43 起提供。
- `./popover` 新增 `PopoverBubbleContent`（及 `PopoverBubbleContentProps` 类型）：点击弹出的同款气泡，尖角跟随触发器。气泡外观相关类型 `BubbleLookProps` / `BubbleShape` / `BubbleVariant` 一并导出。插件里的运行时随 Desktop 0.6.43 起提供。

### Changed

- `ButtonGroup` 玻璃态在深色下的边缘高光减淡；悬停某一项时，与选中项一样隐藏它两侧的分隔线。

## [0.1.2] — 2026-11-27

### Added

- `ButtonGroup` 新增 `variant`（`"glass"` 默认 / `"flat"` / `"ghost"`，类型 `ButtonGroupVariant`）：`flat` 去掉玻璃边、阴影和模糊，只留半透明底；`ghost` 连容器底和分隔线都不画，只有悬停与选中的按钮有底色。组件不判断平台，Windows 这类玻璃效果不好看的地方由调用方传 `variant`，或在样式里按 `data-variant` 覆盖。
- `SessionTopItem` 的 `menuItems` 支持菜单项类型 `kind`（`item` / `checkbox` / `radio` / `label` / `loading` / `empty` / `submenu`，子菜单只支持一层），并新增 `checked`、`disabledReason`；气泡可设 `popoverSize`（`sm` / `md` / `lg`）与 `popoverHost: "dialog"`（配 `dialogTitle`）。`onSelect` 改为可选，因为分组标题与占位行不可点。新增导出 `SessionTopMenuItems`，在已有弹层里复用同一份菜单渲染。
- `./utils` 新增 `GLASS_PANEL_CLASS`：命令面板这类大块玻璃面板的外观，与 `ButtonGroup` 同一套玻璃语言，叠层更厚、模糊更重，保证上面的正文可读。

## [0.1.1] — 2026-11-20

### Added

- 新增 `ColorSwatchPicker` / `ColorPickerPanel`（`./color-swatch-picker` 入口，根入口同时导出）：色点选择器 + 宿主取色面板。预设色点用同色描边标出选中态，`allowCustom` 时末尾多一枚彩虹色点可点开面板——支持吸管取屏幕色（`EyeDropper` 不可用时按钮不渲染）、明度/饱和度拖拽（含方向键）、色相滑轨，以及粘贴 hex / `rgb()` / `hsl()`。面板按「去线留白」做：无边框，靠圆角、留白与底色分层。`defaultOption` 可在最前面多一枚空心色点表示「跟随主题」，选中时回传 `null`——`value: string | null` 里的 null 终于有了产出它的入口；`showLabel={false}` 供外层已有标题的场景去掉色点下方的颜色名。
- 新增 `./color` 颜色纯函数（根入口同时导出）：`parseColor` / `normalizeColor` / `toHex` / `isSameColor` / `rgbToHsv` / `hsvToRgb` / `hueColor`。只做无状态换算，不碰 DOM；alpha 一律忽略，输出统一为 `#rrggbb`。
- 新增 `Stepper`（`./stepper` 入口，根入口同时导出）：数字步进器，`− 数值 +` 三段式，受控 `value` / `onValueChange` 配 `min` / `max` / `step`，数值可点进去直接改（回车或失焦提交、Esc 撤销，非法输入按撤销处理），按住加减号连续变化，到边界时按钮禁用。`precision` 缺省按 `step` 推断小数位，避开浮点尾巴。
- 新增 `SessionTopItem` / `SessionTopGroup`（`./session-top-item` 入口，根入口同时导出）：会话页顶栏的一项，在 `ButtonGroupItem` 之上加三种点击行为——`menuItems` 下拉菜单、`popoverContent` 向下弹出的气泡（内容自定义，传函数可拿到 `close`）、或普通 `onClick`；单独使用时自带胶囊，放进 `ButtonGroup` 则是组内一格。`ButtonGroup` 同时导出 `useInButtonGroup`。
- 新增 `ButtonGroup` / `ButtonGroupItem`（`./button-group` 入口，根入口同时导出）：半透明胶囊按钮组，支持图标、文字、数字 / 红点角标、选中态，`shape` 可选 `pill`（默认）或 `square`。

## [0.1.0] — 2026-09-14

首次发布到 npm。此前它只作为 workspace 包在仓库内被引用，但官方能力市场里的 feishu 与 shimo
两个插件真的 import 了它的组件，没有它们在任何干净环境都装不上。

### Changed

- 包名由 `@vetta/ui` 改为 `@vetta-org/ui`：`@vetta` scope 不属于本账号，公开包统一发在
  `@vetta-org` 下（与 plugin-sdk / plugin-vite / plugin-cli 一致）。

### Added

- 共享 React 组件库，随包发布 TypeScript 源码（`files: ["src"]`），由消费方自行编译。
