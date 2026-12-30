/**
 * 独立模式左右布局里右侧那块无边框卡片，与文件预览同一底色：在容器底色上叠一层前景色，
 * 深浅主题都能与左侧列表分开，不需要分割线。
 */
export const SPLIT_CARD_CLASS =
	"mr-2 mb-2 overflow-hidden rounded-xl bg-[color-mix(in_srgb,var(--activity-surface,var(--background))_95%,var(--foreground))]";
