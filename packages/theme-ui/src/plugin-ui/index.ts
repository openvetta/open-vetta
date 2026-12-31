/**
 * 开放给**插件**的宿主 UI 组件（`@vetta-org/theme-ui/plugin-ui`）。
 *
 * 这里是一份**有意收窄**的清单，不是 theme-ui 的全部：插件通过 Module Federation
 * 共享域拿到宿主的同一份运行时实例，因此列进来的东西就成了宿主与插件之间的公共
 * UI 合同——props 变更会同时影响外置插件，加东西前先确认它值得被这样长期维护。
 *
 * 除 `Markdown`、`FilePreview` 外都是纯展示组件：数据、文案、写回逻辑都由调用方经 props 提供，插件因此
 * 可以在自己的语义下复用宿主的形态（例如看板给「某张卡片」选模型，而宿主输入栏给
 * 「当前会话」选模型，用的是同一个选择器）。`Markdown` 与 `FilePreview` 是宿主连接的组件：渲染器由
 * 宿主在根部经 `HostMarkdownProvider` / `HostFilePreviewProvider` 注入，所以插件拿到的是聊天区与文件
 * 面板同一套规则；未注入时分别退回原样文本与文件名。
 */

// 主题槽位注册表的类型增强（ThemeSurfaceRegistry）。不带上它，插件那侧的 TS program
// 里注册表是空的，组件内 `<ThemeSurface slot="chat.modelSelectorMenu" />` 会被判成 never。
import "../registry";

export type {
	ModelSelectorLabels,
	ModelSelectorOptionView,
	ModelSelectorProviderGroup,
	ModelSelectorTriggerVariant,
	ModelSelectorViewProps,
} from "../chat/ModelSelectorView";
export { ModelSelectorView } from "../chat/ModelSelectorView";
export type { FilePreviewProps } from "../file-preview/host-file-preview";
export { FilePreview } from "../file-preview/host-file-preview";
export type { MarkdownProps } from "../markdown/host-markdown";
export { Markdown } from "../markdown/host-markdown";
export type { MotionSelectOption, MotionSelectProps } from "../settings/MotionSelect";
export { MotionSelect } from "../settings/MotionSelect";
export type { SettingSectionMeta } from "../settings/SettingChrome";
export { SettingHeading, SettingRow, SettingSection } from "../settings/SettingChrome";
export type { FileIconProps } from "../shared/FileIcon";
export { FileIcon } from "../shared/FileIcon";
export { FileIconThemeProvider, useFileIconThemeId } from "../shared/FileIconThemeContext";
export type { VettaKbdKey, VettaKbdPlatform } from "../shared/kbd-keys";
export type { MultiplierTagProps } from "../shared/MultiplierTag";
export { fmtMultiplier, MultiplierTag } from "../shared/MultiplierTag";
export { getProviderIcon, PROVIDER_ICONS, ProviderIcon } from "../shared/provider-icon";
export type { ScrollAreaProps } from "../shared/ScrollArea";
export { ScrollArea } from "../shared/ScrollArea";
export type { ScrollFadeProps } from "../shared/ScrollFade";
export { ScrollFade } from "../shared/ScrollFade";
export type { SegmentedControlItem, SegmentedControlProps } from "../shared/SegmentedControl";
export { SegmentedControl } from "../shared/SegmentedControl";
export type { StageChoiceCardProps } from "../shared/StageChoiceCard";
export { StageChoiceCard } from "../shared/StageChoiceCard";
export type { StageDialogContentProps, StageToolbarAction } from "../shared/StageDialogContent";
export { StageDialogContent } from "../shared/StageDialogContent";
export { attachScrollbarPresence } from "../shared/scrollbar-presence";
export type { VettaKbdProps, VettaKbdSize } from "../shared/VettaKbd";
export { VettaKbd } from "../shared/VettaKbd";
