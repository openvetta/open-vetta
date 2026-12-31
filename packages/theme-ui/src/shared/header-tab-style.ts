import { glassButtonSurfaceClass } from "@vetta-org/ui/glass-button";

/** 顶栏标签的共用外观：活动面板独立模式与 `HeaderTabsView` 画成同一种标签。 */

/**
 * 标签是幽灵态的 ButtonGroup：没有容器底，当前标签是一颗 GlassButton 的样子，其余悬停才有底色，相邻标签之间一条细竖线。
 * 当前标签两侧不画线，底色已经把它和邻居分开。用 ::after 是因为幽灵态会关掉子项的 ::before。
 * 一格里有「切换」和「关闭」两个按钮，ButtonGroupItem 只能是单个按钮，所以格子自己画同一套状态。
 */
export const TAB_SHELL_CLASS = "group/tab relative flex shrink-0 rounded-full transition-colors";

/** 标签底：当前标签用 GlassButton 的材质（顶栏底是纯色，不需要模糊；标签条会裁剪，不要外投影），其余平时没有底。 */
export function tabSurface(active: boolean): {
	readonly className: string;
	readonly "data-active"?: true;
	readonly "data-slot"?: string;
	readonly "data-variant"?: string;
} {
	if (!active) return { className: "hover:bg-foreground/[0.07]" };
	return {
		className: glassButtonSurfaceClass({ blur: false, elevated: false }),
		"data-active": true,
		"data-slot": "glass-button",
		"data-variant": "glass",
	};
}

export const TAB_DIVIDER_CLASS =
	"after:pointer-events-none after:absolute after:top-1/2 after:-left-[4.5px] after:h-3.5 after:w-px after:-translate-y-1/2 after:bg-foreground/15";
/** 32px：与旁边玻璃按钮组的外框等高（28px 按钮加上下各 2px 内边距）；幽灵组的内边距看不见，一律去掉。 */
export const TAB_BUTTON_CLASS =
	"flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full pl-3 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring aria-selected:text-foreground";

/** 标签条还能往哪边滚，那一端就渐隐。 */
export function tabStripFade(overflow: { readonly start: boolean; readonly end: boolean }): string | undefined {
	if (overflow.start && overflow.end) {
		return "[mask-image:linear-gradient(to_right,transparent,#000_1.25rem,#000_calc(100%-1.25rem),transparent)]";
	}
	if (overflow.start) return "[mask-image:linear-gradient(to_right,transparent,#000_1.25rem)]";
	if (overflow.end) return "[mask-image:linear-gradient(to_right,#000_calc(100%-1.25rem),transparent)]";
	return undefined;
}
