# 样式与陷阱

把这页当 checklist：以下几条都踩过坑，足以让插件「加载失败」「元素不可见」「改了不生效」「污染宿主 UI」。

## 样式隔离：正常写 Tailwind 或 CSS

使用 `@vetta-org/plugin-vite` 构建时，插件 CSS 会自动包进以
`[data-vetta-plugin-root="<id>"]` 为根的原生 `@scope`，`:root` / `:host` 会自动映射为
`:scope`。
插件作者不需要手写插件 id 前缀或 cascade layer，可以正常使用 Tailwind，也可以编写业务 CSS。

宿主加载插件 CSS 时还会统一放入低优先级 `vetta-plugins` layer，兼容旧版构建产物，
避免插件样式覆盖 Desktop。插件仍与宿主共享同一 document，不要依赖修改 `body`、`html`
或宿主私有 class；这些选择器在新版构建中不会匹配到插件根以外的元素。

| 允许 | 禁止 |
| --- | --- |
| JSX：`className="flex h-8 gap-2 rounded-lg bg-background text-foreground"` | 依赖修改 Desktop 私有 class |
| `.panel button { padding: 8px }` 等插件业务样式 | 用 `body` / `html` 定制 App 外壳 |
| 在 `:root` 定义插件内部变量（构建后映射到插件根） | `createPortal(..., document.body)` 逃出插件根 |

主题色优先用 **宿主 CSS 变量**对应的 Tailwind 语义类（或 `var(--foreground)` 仅出现在不可避免的例外里）：`--foreground` / `--background` / `--border` / `--primary` / `--muted` 等。

### Tailwind 入口

需要 Tailwind 时，`src/style.css` 可以直接导入完整 Tailwind；preflight 和 utilities 都会被自动限制在插件根：

```css
@import "tailwindcss";
```

- Vite 配 `@tailwindcss/vite`；入口 `import "./style.css"` 一次即可。
- `vettaPluginFederation` 会在 Tailwind 编译前自动注入
  `@vetta-org/plugin-sdk/tailwind-theme.css` 的纯 Token 契约；插件不需要导入
  Desktop CSS、SDK 主题 CSS，也不需要重复声明 `@theme`。
- `plugin.json`：`"styles": ["dist/style.css"]`。
- 如不需要 preflight，也可以继续只导入 `theme.css` + `utilities.css` 以减小产物。

`text-foreground`、`text-card-foreground`、`text-muted-foreground/60`、
`bg-card`、`border-border` 等语义工具类会引用宿主运行时 CSS 变量并随主题切换；
插件制品不包含 Desktop 的实际颜色值或组件样式。

### JSX 示例

```tsx
// ✅ 仅 Tailwind className
function Panel() {
  return (
    <div className="flex h-full flex-col gap-2 p-3 text-sm text-foreground">
      <button type="button" className="rounded-md border border-border bg-accent px-2 py-1">
        刷新
      </button>
    </div>
  );
}

// ✅ 也可以 import 插件自己的业务 CSS，构建工具会自动加作用域
// import "./panel-styles.css";
```

Agent 写插件时可以按普通 React 项目使用 `className` 或 CSS；不要为了隔离手写插件 id 前缀。

---

## 面板类 slot 布局边界（禁止 viewport 级浮层）

插件 UI 与宿主**共享同一 document / 同一 React 树**（无 iframe / Shadow 沙箱）。面板类扩展点渲染在活动面板的有限矩形内，**不得**做成贴浏览器/App 视口的全局浮层。

### 哪些算「面板类」

| 扩展点 | 布局预期 |
| --- | --- |
| **`registerFilePreview`** | 内容铺满预览区；所有 UI 留在预览壳内 |
| **`registerActivityTab`** | 内容铺满 Tab 面板；所有 UI 留在面板内 |
| **`registerBottomPanel`** | 内容铺满自己的分格；关闭确认交给宿主，不要自己画对话框 |
| **`registerInputAction` 面板内容**（若有） | 同面板约束 |
| **`registerGlobalSlot`** | **例外**：这是全局浮层扩展点，可相对视口布局 |
| **`ctx.ui.notify`** | **例外**：全局 Toast，由宿主渲染，不要自己造右上角固定条 |

### 硬规则（agent / 作者）

1. **禁止**在面板类 slot 内用 Tailwind `fixed` / `sticky` 去贴窗口（如 `fixed right-4 top-4`、`fixed inset-0` 当全屏遮罩）。
2. **禁止**超高 z-index 抢宿主 chrome（如 `z-[2147483647]`）。面板内层级用普通 `z-10` / `z-20` 即可。
3. 面板内需要「浮在内容上」的工具条 / 调试按钮：根节点 `relative`，子节点用 **`absolute`**（相对面板，不是视口）。
4. 需要真正的**全局** UI（设置引导、跨页面悬浮球）→ 用 **`registerGlobalSlot`**（权限 `ui.slot.global`），不要塞进 file-preview / activity-tab。
5. 需要错误/提示 → **`ctx.ui.notify`**，不要自己 `fixed` 一个 Toast。
6. **不要** `createPortal(..., document.body)` 把节点挂到 body 逃出面板；弹层留在组件树内，或 portal 到本面板根节点（若必须 portal）。

### 正反例

```tsx
// ❌ 相对视口：会跑到 App 窗口角落 / 盖住宿主 chrome
<button type="button" className="fixed right-4 top-4 z-[2147483647] ...">
  测试
</button>

// ✅ 相对预览/面板根：工具条贴在内容区右上角
function Preview() {
  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden">
      <button
        type="button"
        className="absolute right-3 top-3 z-10 rounded-md border border-border bg-background px-2 py-1 text-xs"
      >
        测试
      </button>
      {/* 预览主体 */}
    </div>
  );
}
```

### 宿主侧兜底（file-preview）

`registerFilePreview` 的挂载壳会建立 **fixed containing block**（`transform`）并 `overflow: hidden` + stacking `isolate`：即便误写了 `fixed`，也会被收进预览矩形，而不是贴 App 视口。  
**这是兜底，不是许可证**——实现仍须按上面规则写 `absolute` / 走 global / notify。activity-tab 等其它面板目前主要靠约定；不要依赖「写 fixed 宿主会修好」。

详见 [ui-slots.md → 文件预览](./ui-slots.md#文件预览-registerfilepreview)。

---

## Module Federation 顶层 JSX 陷阱

**模块顶层不要使用共享依赖（含 JSX）。**

MF 的共享模块（`react` / `react/jsx-runtime`）是**异步填充**的——bootstrap 完成前为 `undefined`。模块顶层的 JSX 字面量会在模块求值时立即执行，此时 `jsx` 运行时还没就位：

```tsx
// ❌ 顶层 JSX：模块求值即抛 TypeError: ... is not a function，整个插件加载失败
const ICON = <svg viewBox="0 0 24 24" />;

// ✅ 放进组件函数体或 activate() 内（求值被推迟到运行时，依赖已就位）
function Icon() {
  return <svg viewBox="0 0 24 24" />;
}
```

同理，别在模块顶层直接调用任何共享依赖的运行时值。图标、常量化的 JSX、`React.createContext(...)` 等都放进函数体内或 `activate()`。

## React 是宿主单例

`react` / `react-dom` 运行时由**宿主作为共享单例**提供，不打进你的 bundle（`vettaPluginFederation` 已设 `singleton + import:false`）。因此：

- 你的插件与宿主用**同一个 React**，hook、context、状态都跨得过去（这正是 `useActiveConversation` 等能工作的前提）。
- `package.json` 里的 `react` 只用于类型与本地构建，别试图 bundle 一份自己的 React。
- `@vetta-org/plugin-sdk` 同样 external，运行时由宿主提供。

## 可选：`@vetta-org/ui` 宿主 primitives

插件**可以**直接使用宿主的设计系统 primitives，与 App chrome 对齐：

```tsx
import { Button, Switch, Slider, Dialog, DialogContent, cn } from "@vetta-org/ui";
```

同时在 Vite 配置中显式开启宿主 UI 共享：

```ts
vettaPluginFederation({
  name: "my_plugin",
  hostUi: true,
});
```

约定：

| 项 | 说明 |
| --- | --- |
| 运行时 | 由宿主单例提供（MF share + `vetta-host://ui`），**不要**打进插件 bundle |
| 构建 | `hostUi: true` 会把 `@vetta-org/ui` 设为 `shared.singleton + import:false`，并 rollup external |
| `package.json` | 仅作类型 / 本地 tsc：`devDependencies` 里 `@vetta-org/ui`（仓库内 `workspace:*`，仓库外按发布版本） |
| 样式 | 组件 class 走宿主全局 token / Tailwind；插件 scoped CSS **管不到** Dialog 等 portal 到 `document.body` 的浮层（浮层依赖宿主已加载的全局样式，这是预期行为） |
| 宿主版本 | 需要宿主提供 `vetta-host://ui` shim：desktop **>= 0.5.31**，且 `@vetta-org/plugin-vite` **>= 0.0.5**。旧宿主上 import `@vetta-org/ui` 会在加载插件时解析失败（模块找不到，整个插件不激活）——若你的插件要兼容更早的 App，就别用这条通道，自写 JSX + 语义 class |
| 稳定性 | **半稳定、可选**。宿主会尽量不无故破坏，但不对跨 App 大版本做 semver 承诺；props / 导出变更时官方插件随 monorepo 同改 |
| 不在此列 | `@vetta-org/theme-ui/plugin-ui` 是独立的按需共享合同，见下节；不要从其它 `@vetta-org/theme-ui/*` 入口导入宿主业务 View |

默认路径仍是：自写 JSX + 语义 class（`bg-background` / `text-foreground`…）。`@vetta-org/ui` 适合按钮、开关、对话框等控件统一，不是强制。未导入它的插件不要开启 `hostUi`，也不要声明该依赖。

### 可用组件速查

| 组件 | 用途 |
| --- | --- |
| `Button` | 按钮。`variant`：`default` / `primary` / `outline` / `secondary` / `ghost` / `destructive` / `link`，以及 **`field`**（设置页里设置项右侧的操作按钮：muted 底、无边框、12px，与下拉 / 输入框同皮）；`size`：`xs` / `sm` / `default` / `lg` / `icon-xs` / `icon-sm` / `icon` / `icon-lg` |
| `ButtonGroup` + `ButtonGroupItem` | **按钮组**：半透明胶囊里并排若干操作按钮，用于悬浮在内容之上的工具条（如页头右上角）。胶囊外缘用内阴影做出玻璃边：只在深色里上沿亮、下沿淡并带投影；浅色没有投影和高亮。没有跟随指针的高光。`ButtonGroup` 属性：`shape`（`"pill"` 胶囊，默认 / `"square"` 圆角方形）、`variant`（`"glass"` 默认 / `"flat"` 只留半透明底，不加阴影和模糊 / `"ghost"` 不画容器底和分隔线；需要 Desktop 0.6.23+ 与 `@vetta-org/ui` `^0.1.2`）、`blur`（背景模糊，只对 `glass` 生效，默认开；贴在纯色背景上可关）。`ButtonGroupItem` 属性：`icon`、`label`（不传即纯图标按钮，须配 `title` / `aria-label`）、`badge`（数字计数，超过 99 显示 `99+`；`true` 为小红点；也可传节点）、`active`（选中态，同时设 `aria-pressed`），其余同原生 `button`。选中项两侧的分隔线会自动隐藏 |
| `SessionTopItem` / `SessionTopGroup` | 宿主内部用的顶栏按钮：`ButtonGroupItem` 外观，点击向下弹出气泡（`popoverContent`）或下拉菜单（`menuItems`）。插件**不用**它来做顶栏动作——`registerHeaderAction` 是声明式的，宿主统一渲染并管理收纳与排序，详见 [ui-slots](./ui-slots.md#会话页顶栏动作-registerheaderaction)；它仍可用于你自己页面里的同款按钮 |
| `DropdownMenu*` | 菜单（`DropdownMenuTrigger` / `Content` / `Item` / `Separator` / `RadioGroup` / `Sub` …） |
| `Select*`、`SELECT_TRIGGER_CLASS`、`SELECT_PANEL_CLASS` | 下拉选择（Radix）；后两个常量是设置页下拉的触发器 / 面板皮肤，自拼触发器时用 |
| `Popover*` / `Dialog*` / `Drawer*` / `Switch` / `Slider` / `StepSlider` / `Stepper` / `Input` / `Calendar` / `DatePicker` / `Spin` / `cn` | 其余基础控件 |
| `ColorSwatchPicker` | **色点选择器**：一排圆形色块，选中项用同色描边圈出，下方显示当前颜色名。`value` / `onChange` 受控；`options` 传 `{ value, label }[]`（`value` 支持 `#rgb` / `#rrggbb` / `rgb()` / `hsl()`，内部统一规范到 `#rrggbb` 回写）。`allowCustom` 打开后末尾多一枚彩虹色点，点开是宿主取色面板：可以直接吸屏幕颜色（`EyeDropper`，宿主不支持时该按钮不出现）、拖明度 / 饱和度、拽色相滑轨，或者粘贴 hex / `rgb()` / `hsl()`。`defaultOption={{ label }}` 会在最前面多一枚空心色点，表示「不指定颜色、跟随宿主主题」，选中它时 `onChange(null)`。`showLabel={false}` 去掉色点下方的颜色名（外层已有「颜色」这类标题时用）。`size`（`sm` / `default`）、`disabled`，文案（标题、自定义、无障碍名）全走 `labels`；`labels.title` 传空串可去掉标题 |
| `ColorPickerPanel` | 上面那个取色面板本身（无弹层外壳），用于插件自己的浮层里。`value` 为 `#rrggbb`、`onChange` 实时回调；不提供 alpha，颜色一律按不透明处理 |
| `parseColor` / `normalizeColor` / `toHex` / `isSameColor` / `rgbToHsv` / `hsvToRgb` / `hueColor` | 同一套颜色纯函数：解析各种写法、统一成 `#rrggbb`、判断两个写法是否同一颜色、RGB ↔ HSV 换算。插件自己存颜色（例如给卡片配色）时用它比较与渲染，别各写一份 |
| `Stepper` | **数字步进器**：`− 数值 +` 三段式，用于设置页里改秒数、端口、并发数这类离散数值。`value` / `onValueChange` 受控；`min` / `max` / `step` 决定范围与网格（以 `min` 或缺省 0 为原点取整），`precision` 控制显示小数位（缺省按 `step` 推断，所以 `step={0.1}` 不会显示成 `0.30000000000000004`）；`suffix` 显示单位（`"s"` / `"px"` / `"%"`），不参与编辑。数值可直接点进去改，回车或失焦提交、Esc 撤销，非法输入按撤销处理而不是静默吞成 0；按住加减号会连续变化（450ms 后每 90ms 一步）。到达 `min` / `max` 时对应按钮 disabled，用户能看见「到头了」。按钮的无障碍名由 `labels` 传入（缺省英文 `Increase` / `Decrease`），**中文界面请自己传本地化文案** |

```tsx
import { Button, ButtonGroup, ButtonGroupItem } from "@vetta-org/ui";

function Toolbar({ unread, panelOpen, onRun, onTogglePanel }: Props) {
  return (
    <ButtonGroup>
      <ButtonGroupItem icon={<PlayIcon />} title="运行" onClick={onRun} />
      <ButtonGroupItem icon={<BellIcon />} label="通知" badge={unread} />
      <ButtonGroupItem icon={<SidebarIcon />} title="面板" active={panelOpen} onClick={onTogglePanel} />
    </ButtonGroup>
  );
}

// 设置项右侧的操作按钮
<Button variant="field" onClick={onExport}>导出</Button>
```

顶层不要对 `@vetta-org/ui` 做立即求值（与 React 相同，见上文「MF 顶层 JSX 陷阱」）——在组件函数内使用即可。

## 按需：`@vetta-org/theme-ui/plugin-ui` 宿主成品 UI

少量经过明确审核的宿主成品组件（模型选择器视图、`MotionSelect`、`SettingSection` / `SettingRow` / `SettingHeading`、供应商图标等）会从窄入口 `@vetta-org/theme-ui/plugin-ui` 开放。
它不是默认共享依赖；只有实际使用这些组件的插件才应开启：

```ts
vettaPluginFederation({
  name: "my_plugin",
  hostThemeUi: true,
});
```

同时在 `devDependencies` 声明基础包 `@vetta-org/theme-ui`（仓库内使用
`workspace:*`）。`hostThemeUi` 只让运行时从宿主共享域取组件，不会把 Theme UI
打进插件 bundle。不要为了消除构建警告给未使用该入口的插件增加依赖；也不要把
`@vetta-org/theme-ui` 的其它业务入口当作插件公共 API。

### 宿主成品组件

下列组件与桌面端自己用的是同一份，用来在插件的设置面板、列表里做出一致的外观。除 `Markdown`、`FilePreview` 外都是纯展示组件，
文案与数据都由调用方经 props 传入；`Markdown` 与 `FilePreview` 连着宿主，见[下文](#markdown-宿主的-markdown-渲染器)与[内嵌文件预览](#filepreview-内嵌文件预览)：

| 组件 | 用途 |
| --- | --- |
| `MotionSelect` | 设置页下拉：`value` / `onValueChange` / `options`（`{ value, label, disabled?, title?, group? }`）/ `placeholder` / `disabled` / `triggerClassName`。触发器与 `@vetta-org/ui` 的 `Select` 一致，弹出的是 `DropdownMenu` 的 `glass` 外观，宽度随选项内容撑开。`group` 是分组标题：相邻且同组的选项排在同一标题下，选中后触发器显示「分组 · 选项」；旧宿主忽略它，选项平铺 |
| `SettingSection` | 设置分组卡片：可选标题 / 说明 + 圆角边框容器。`section` 传 `{ id, title? }`，`id` 用作锚点 |
| `SettingRow` | 分组卡片里的一行设置项卡片：左侧 `title` / `description`，右侧放控件（`children`）；`border={false}` 去掉底部分隔线（最后一行） |
| `SettingHeading` | 与分组同款的 15px 小节标题。**必填 `section={{ id, title? }}`**（与 `SettingSection` 同形）：只传 `title` 会在渲染期读 `section.id` 而抛错 |
| `SegmentedControl` | **分段控件**：并排若干互斥选项，选中项垫一枚圆角胶囊、切换时滑动过去（弹簧动画），与宿主设置页、能力页同一套。`items` 传 `{ key, label, icon?, count?, badge? }[]`（`count` 是跟在标题后的灰字计数，0 不显示；`badge` 是红色未读徽标）、`value` / `onChange` 受控，泛型推断 `key` 联合类型；`className` 加在容器上，`suppressLayoutAnimation` 在容器尺寸动画期间关掉指示器滑动以免抖动。需要 Desktop 0.6.21+ 与 `@vetta-org/theme-ui` `^0.2.0` |
| `StageDialogContent` | **全屏舞台浮层**：没有卡片，内容直接放在模糊背景上，点空白处或按 Esc 关闭，与宿主「制作小票」「应用图标」同一套，适合海报、大图这类单件展示。`artwork` 是主体，里面的宫格容器加上 `data-stage-backdrop` 后，点卡片之间的空白也会关闭（旧版 Desktop 忽略该标记）；`children` 可选，是右侧 240px 的说明列；`closeLabel` 可选，传入后窗口右上角出现圆形关闭按钮（已避开 Windows 窗口控制按钮），文字用作提示与读屏名称，**请传本地化文案**；`toolbar` 可选，是关闭按钮左侧的一排圆形图标入口（`{ key, icon, label, onClick }[]`，`icon` 是 iconify 类名，Desktop 0.6.42+）；`onOpenAutoFocus` / `onCloseAutoFocus` 控制焦点。需要 Desktop 0.6.39+ 与 `@vetta-org/theme-ui` `^0.2.1`，用法见[下文](#全屏舞台浮层-stagedialogcontent) |
| `StageChoiceCard` | **舞台选择卡**：新会话页选项目同款，深一档底色，悬停变亮，选中时隔一圈底色描一道蓝边。`selected` 必填，`highlighted` 表示键盘停在这一项；`role` 取 `"option"`（缺省，放进 `role="listbox"`）或 `"radio"`（放进 `role="radiogroup"`）；其余属性透传给 `<button>`，排版写在 `className` 里。蓝边画在卡片外 4px，滚动容器要留出余量（如 `p-1.5`）。需要 Desktop 0.6.42+ 与 `@vetta-org/theme-ui` `^0.2.2` |
| `ScrollFade` | **渐隐滚动容器**：还有内容时对应边缘渐隐，不显示滚动条。`edges` 取 `"bottom"`（缺省）或 `"both"`，`fadeSize` 是渐隐高度（px）。需要 Desktop 0.6.42+ 与 `@vetta-org/theme-ui` `^0.2.2` |
| `ScrollArea` | **纵向滚动区**：滚动条与会话页、文件面板同款，平时是细线，靠近时变粗。`revealOnHover` 让滚动条在指针移进来时才显示，适合并排的面板；`edges="none"` 去掉边缘渐隐；`onScrollRef` 取滚动元素。滚动元素由别的库创建时，给它加 `presence-scrollbar presence-scrollbar-reveal` 两个类名，再调用 `attachScrollbarPresence(element)`，返回值是清理函数。需要 Desktop 0.6.83+ 与 0.11.0 之后的 `@vetta-org/theme-ui` |
| `Markdown` | **宿主 Markdown 渲染器**：`<Markdown text={...} />`，规则与聊天区一致，用法见[下文](#markdown-宿主的-markdown-渲染器)。需要 Desktop 0.6.46+ 与 `@vetta-org/theme-ui` `^0.2.3` |
| `FileIcon` | **文件类型图标**：`<FileIcon name="报告.docx" />`，与文件面板同一套彩色图标，按扩展名和常见文件名（`package.json`、`Dockerfile` 等）取；`name` 可以是带目录的路径，`directory` 取目录图标，缺省 14px，`className` 改尺寸。图标样式由宿主提供，插件不必自带图标集。需要 Desktop 0.6.46+ 与 `@vetta-org/theme-ui` `^0.2.3` |
| `FilePreview` | **内嵌文件预览**：`<FilePreview name="报告.docx" data={bytes} />`，与文件面板同一套预览器，用法见[下文](#filepreview-内嵌文件预览)。需要 Desktop 0.6.46+ 与 `@vetta-org/theme-ui` `^0.2.3` |
| `VettaKbd` | **快捷键键帽**：`keys` 传快捷键串（`"mod+shift+k"`）或键位数组，渲染成一组浮雕键帽，与设置页快捷键、应用快照的键盘预览同一套质感。`mod` 在 macOS 显示 ⌘、Windows 显示 Ctrl；`ctrl` 始终是物理 Control 键（mac 上 ⌃）；需要完全分系统时把该项写成 `{ mac, windows, linux }`。另有 `size`（`xs` 默认 / `sm`）、`separator`（键之间显示 `+`）、`platform`（强制平台，缺省按窗口判断）。键帽整体带读屏文案（「⌘ K」读作「Command K」） |

```tsx
import { Button } from "@vetta-org/ui";
import { MotionSelect, SettingRow, SettingSection } from "@vetta-org/theme-ui/plugin-ui";

<SettingSection section={{ id: "my-plugin-general", title: "常规" }}>
  <SettingRow title="输出格式" description="导出时使用的默认格式">
    <MotionSelect
      value={format}
      onValueChange={setFormat}
      options={[
        { value: "md", label: "Markdown" },
        { value: "pdf", label: "PDF" },
      ]}
    />
  </SettingRow>
  <SettingRow title="立即导出" border={false}>
    <Button variant="field" onClick={onExport}>导出</Button>
  </SettingRow>
</SettingSection>
```

### 全屏舞台浮层 StageDialogContent

它只是浮层内容，外层用 `@vetta-org/ui` 的 `Dialog`，所以 `hostUi` 与 `hostThemeUi` 都要开启：

```tsx
import { Dialog, DialogDescription, DialogTitle, DialogTrigger } from "@vetta-org/ui";
import { StageDialogContent } from "@vetta-org/theme-ui/plugin-ui";

<Dialog>
  <DialogTrigger>查看海报</DialogTrigger>
  <StageDialogContent
    closeLabel="关闭"
    artwork={
      <div data-vetta-plugin-root="my-plugin">
        <img className="max-h-[75vh] rounded-xl" src={posterUrl} alt="海报" />
      </div>
    }
  >
    <DialogTitle>分享海报</DialogTitle>
    <DialogDescription>保存成图片后可以直接分享。</DialogDescription>
  </StageDialogContent>
</Dialog>
```

- **不要自己打包 `radix-ui` 来写外层 Dialog**：两份 radix 的上下文不通，打开时会直接报错。
- 必须有 `DialogTitle`，也建议有 `DialogDescription`；不想显示就加 `className="sr-only"`，放进 `artwork` 里。
- 浮层渲染在 `document.body` 下，插件 CSS 默认管不到。`artwork` 和 `children` 里用到插件自己的样式时，
  各包一层 `data-vetta-plugin-root="<插件 id>"`。
  **类名写在这层的里面，不要写在它自己身上**：插件 CSS 编译成 `@scope`，只匹配根节点里面的元素，
  根节点自己的 `w-*`、`flex` 等不会生效，宽度会跟着内容忽宽忽窄。
- 它盖住整个窗口，只在用户主动点击后打开，不要自动弹出。
- `toolbar` 放离开舞台的快捷入口（如「设置」），两三个为限；入口的 `onClick` 里先关掉舞台再跳转。
- 旧宿主没有这个导出，插件会加载失败；要兼容 0.6.39 之前的 Desktop 就不要使用它。
- 舞台上让用户从几项里挑一个时，每项用 `StageChoiceCard`，列表用 `ScrollFade`（留 `p-1.5` 给选中描边），
  与宿主选项目一致。示例见 `packages/plugins/presets/prompt-optimizer`。

### Markdown 宿主的 Markdown 渲染器

要渲染 Markdown 时不必再自带 `react-markdown`：`Markdown` 用宿主聊天区同一个渲染器，代码高亮、公式、Mermaid、文件徽标和链接处理都与聊天区一致，主题也随宿主。

```tsx
import { Markdown } from "@vetta-org/theme-ui/plugin-ui";

<Markdown text={commit.message} className="text-xs" />
```

| 属性 | 说明 |
| --- | --- |
| `text` | 必填，Markdown 源文本 |
| `cwd` | 可选，解析相对文件链接的基准目录；省略时取当前会话所在项目。传 `null` 表示不绑定任何目录 |
| `isStreamingTail` | 可选，文本仍在流式追加时设为 `true`，渲染器会对未闭合的语法放宽处理并做渐显 |
| `className` | 可选，加在渲染结果的外层节点上 |

- 需要 Desktop 0.6.46+，且开启 `hostThemeUi: true`。旧宿主没有这个导出，`Markdown` 在运行时是 `undefined`，渲染它会报错；要兼容更早的 Desktop 就不要使用它，并在 `plugin.json` 里声明最低宿主版本。
- 排版沿用宿主聊天区的字号与间距，比插件里常见的 12px 紧凑样式更大。`className` 只加在外层，需要缩小时在这里调字号，不要去覆盖内部元素。
- 宿主尚未接入渲染器的环境（例如插件自己的单元测试）里，它退回为原样文本，不会抛错。
- 点击文件、链接的行为由宿主决定（打开预览、浏览器面板等），插件无法接管。

### FilePreview 内嵌文件预览

要在插件自己的界面里显示一个文件（改动前后的文档、附件、生成的图片），不必自己实现各格式的预览：`FilePreview` 用的就是文件面板那一套，按扩展名交给宿主已注册的预览（Word、Excel、PowerPoint、PDF、图片、音视频等由对应的预览插件负责），文本按宿主的代码高亮显示，都不支持时显示宿主的「无法预览」。

```tsx
import { FilePreview } from "@vetta-org/theme-ui/plugin-ui";

const { data } = await ctx.fs.readBinaryFile(path); // base64
const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

<FilePreview name="验收报告.docx" data={bytes} className="h-[480px]" />
```

| 属性 | 说明 |
| --- | --- |
| `name` | 必填，文件名，**须带扩展名**：宿主按扩展名选预览器 |
| `data` | 必填，文件内容，`Blob`、`ArrayBuffer` 或 `Uint8Array` |
| `className` | 可选，加在预览外层。预览铺满这一层，**高度由调用方给**：放在定高的面板里用 `h-full`，放在自然高度的列表里给一个固定高度 |

- 需要 Desktop 0.6.46+，且开启 `hostThemeUi: true`。旧宿主没有这个导出，渲染它会报错；要兼容更早的 Desktop 就改用 `ctx.ui.previewFile` 打开全屏预览。
- 内容由插件读好交进来，宿主不替插件读盘，所以组件本身不需要权限；读文件用到的 `fs.read`、`agent.command.run` 照常声明。内容整份放在内存里，适合文档、图片这类几十 MB 以内的文件，不适合大视频。
- 取某个历史版本时，`ctx.command.run("git", ["cat-file", "blob", "<rev>:<path>"], { stdoutEncoding: "base64" })` 拿到原始字节（Plugin API `^2.17.0`），见 [command](./conversation-and-agent.md#命令执行-command)。示例：`packages/plugins/presets/git`。
- `data` 换成新的对象时预览重新加载。每次渲染都新建 `Uint8Array` 会让预览反复重载，读好后存进 state 或 memo。
- 宿主尚未接入预览器的环境（例如插件自己的单元测试）里，它只显示文件名，不会抛错。

只是要让用户选一个模型时，不要用这里的 `ModelSelectorView` 自己拼数据，直接用
`@vetta-org/plugin-sdk` 的 `ModelPicker`（见 [ai](./ai.md#让用户选模型modelpicker)）：
数据和行为都由宿主提供，与输入栏的模型选择器完全一致，也不需要开启 `hostThemeUi`。
`ModelSelectorView` 只留给需要完全自定义清单的场景。

## 缓存刷新

插件 bundle 经 `vetta-plugin://` 协议加载，**Chromium 会缓存 `remoteEntry.js`**——你改了代码重装，**重启 App 也未必清掉旧缓存**，表现为「改动不生效」。

可靠的强刷办法：**把 `plugin.json` 的 `version` 往上 bump**，宿主当作新版本重新拉取。配合在设置页 `reload(id)`（或重开 App）。调试期每次有效改动都建议 bump 一下 patch 版本。

**开发期更省事的做法：热更新（`npx vetta-plugin-cli watch`）**。对已安装过一次的插件开启后，宿主把该插件 dev 链接到工程目录并常驻 `vetta-plugin dev`：React / CSS 走 HMR，清单与 agent 等资源定向重载，无需 bump / 重打 zip / 手动 reload。`watch --stop`（或重启 App）后回落安装目录。dev 会话内新增的普通权限仅在内存中放行；要在关闭热更新或重启后保留，仍需重新应用插件。

## 清理副作用

`ctx.ui.register*` 返回的 `Disposable` 由宿主在卸载时统一处置，**无需**手动 dispose。自己创建的副作用（`setInterval`、`window.addEventListener`、订阅、业务运行时等）应由 `activate()` 返回 cleanup 函数或 `Disposable` 清理。

宿主热更新采用 last-known-good 替换：新 activation 准备完成后才发布，并在随后释放旧 activation。返回值 cleanup 与具体 activation 一一绑定，因此不要用模块级可变单例在新旧实例之间传递运行时所有权。模块级 `deactivate()` 仅用于兼容无重叠所有权的旧插件。

**这条最容易在 UI 组件上翻车**：组件在**渲染期**回头去读模块级运行时，就会读到别的 activation 的那一份，或读到刚被旧实例 `deactivate()` 清空的 `null`——重载后一进页面就白屏报错。运行态要在 `activate()` 里建好并由该次注册的组件**闭包持有**：

```tsx
// ❌ 渲染期读模块级单例：旧实例的 deactivate() 会把它清成 null
let store: Store | null = null;
export default definePlugin({
  activate(ctx) {
    store = new Store(ctx);
    ctx.ui.registerWorkspaceView({ id: "board", label: "…", component: BoardView });
  },
  deactivate() { store = null; },        // 这一句会打死「新」实例刚注册的视图
});
function BoardView() { return <Board store={getStore()} />; }

// ✅ 闭包持有本次 activation 的运行态；层级深就用 context 往下传
export default definePlugin({
  activate(ctx) {
    const store = new Store(ctx);
    ctx.ui.registerWorkspaceView({
      id: "board",
      label: "…",
      component: () => <RuntimeProvider value={store}><BoardView /></RuntimeProvider>,
    });
  },
});
```

没有需要自己释放的资源（订阅、定时器、长驻进程）时，**不要为了对称写一个 `deactivate()`**——注册的贡献本来就由宿主统一处置，多写反而制造上面这条竞态。

## 权限缺失的两种后果

复习 [permissions.md](./permissions.md)：部分注册点缺权限**抛错**（中断该次调用）、部分**跳过+警告**（不影响其它能力）。把可选能力的注册各自独立，避免一处 throw 掉整段 `activate()`。

## 错误必须上报用户（notify）

预览解析、工具执行、读盘、调用外部库等**可能失败**的路径：

- **禁止**只 `catch` 成一句「失败了」写在组件里、不把原始 `error` 交给宿主。
- **必须**调用 `ctx.ui.notify({ message: 用户可读摘要, error })`（无权限）。宿主右下角 Toast 提供 **「复制堆栈」**，便于用户粘贴给 agent / 反馈。
- 组件内仍可保留简短失败 UI；notify 与内联文案互补，不是二选一。
- 在 `activate` 里把 `notify` 赋给模块变量，供组件闭包使用（组件 props 不含 `ctx`）。

完整约定与示例见 [ui-slots.md → 全局通知 notify](./ui-slots.md#全局通知-notify)。

## 文件预览必须考虑大文件

做 `registerFilePreview` 时**禁止**「小样例能开就交差」：

- **优先 `file.getUrl()`**（Range 流式），需要整包时用 `fetch(url).arrayBuffer()`；不要默认 `readBytes()`。
- `readBytes` / `readText` 经 IPC **约 10MB 硬上限**，再大直接抛错——只靠它们的预览在真实 pptx/pdf/音视频上会大面积失败。
- 读 `file.size`、做 loading/取消、超大时降级或明确提示；失败走 `notify({ message, error })`。

细则、选型表与正反例见 [ui-slots.md → 文件预览 / 大文件](./ui-slots.md#文件预览-registerfilepreview)。
