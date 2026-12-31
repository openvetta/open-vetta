import { cn } from "@vetta-org/ui/utils";
import { type CSSProperties, type JSX, useCallback, useEffect, useState } from "react";
import { ScrollFade, type ScrollFadeProps } from "./ScrollFade";
import { attachScrollbarPresence, SCROLLBAR_TRACK_WIDTH } from "./scrollbar-presence";
import "./presence-scrollbar.css";

export interface ScrollAreaProps extends Omit<ScrollFadeProps, "axis" | "opaqueRight"> {
	/** 滚动条轨道顶端让开的距离（CSS 长度），例如吸顶标题的高度。默认 `0px`。 */
	scrollbarInsetTop?: string;
	/** 滚动条轨道底端让开的距离（CSS 长度）。默认 `0px`。 */
	scrollbarInsetBottom?: string;
}

/**
 * 通用纵向滚动区，滚动条与会话页相同：平时是淡细线，指到轨道上变粗，指针离开应用时隐藏。
 * 还有内容没滚到的一边会渐隐（`edges`、`fadeSize` 同 `ScrollFade`），滚动条本身不跟着淡出；
 * 长文档这类不需要渐隐的地方传 `edges="none"`。外层加 `presence-scrollbar-host` 时，指针移进来才显示滚动条。
 *
 * 高度由调用方给（如 `min-h-0 flex-1` 或 `max-h-*`）。滚动容器由别的库创建时，改用
 * `presence-scrollbar` 类名加 `attachScrollbarPresence`。
 */
export function ScrollArea({
	className,
	onScrollRef,
	scrollbarInsetTop = "0px",
	scrollbarInsetBottom = "0px",
	style,
	...props
}: ScrollAreaProps): JSX.Element {
	const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
	const setRef = useCallback(
		(element: HTMLDivElement | null) => {
			setScroller(element);
			onScrollRef?.(element);
		},
		[onScrollRef],
	);
	useEffect(() => (scroller ? attachScrollbarPresence(scroller) : undefined), [scroller]);

	return (
		<ScrollFade
			{...props}
			className={cn("presence-scrollbar overflow-y-auto", className)}
			onScrollRef={setRef}
			opaqueRight={SCROLLBAR_TRACK_WIDTH}
			style={
				{
					...style,
					"--presence-scrollbar-inset-top": scrollbarInsetTop,
					"--presence-scrollbar-inset-bottom": scrollbarInsetBottom,
				} as CSSProperties
			}
		/>
	);
}
