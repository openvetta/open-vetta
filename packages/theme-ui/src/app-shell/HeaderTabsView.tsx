import { ButtonGroup } from "@vetta-org/ui/button-group";
import { cn } from "@vetta-org/ui/utils";
import { type JSX, type KeyboardEvent, useLayoutEffect } from "react";
import { useTabStripScroll } from "../activity/use-tab-strip";
import {
	TAB_BUTTON_CLASS,
	TAB_DIVIDER_CLASS,
	TAB_SHELL_CLASS,
	tabStripFade,
	tabSurface,
} from "../shared/header-tab-style";

export interface HeaderTabsViewProps<T extends string> {
	readonly tabs: readonly { readonly key: T; readonly label: string }[];
	readonly active: T;
	readonly onSelect: (key: T) => void;
	/** 给读屏的名称。 */
	readonly label: string;
}

/**
 * 页面自己的顶栏标签，放进页头左侧，外观同活动面板独立模式。只切换，不能关闭或排序。
 * 放不下时先让右侧收起文字（见 header-crowding），再不够标签横向滚动；页头右侧不会被压窄，放在那边会撑出窗口。
 */
export function HeaderTabsView<T extends string>({
	tabs,
	active,
	onSelect,
	label,
}: HeaderTabsViewProps<T>): JSX.Element {
	const { stripRef, overflow, onScroll, onWheel } = useTabStripScroll(active, tabs.length);

	// 标签条能滚动，看实际占用的宽度永远都「放得下」，所以把完整显示要多宽报给顶栏。
	useLayoutEffect(() => {
		const root = stripRef.current?.parentElement;
		if (root && stripRef.current) root.dataset.headerDemand = String(stripRef.current.scrollWidth);
	});

	const onKeyDown = (event: KeyboardEvent): void => {
		const current = tabs.findIndex((tab) => tab.key === active);
		const last = tabs.length - 1;
		const target: Record<string, number> = {
			ArrowRight: current === last ? 0 : current + 1,
			ArrowLeft: current <= 0 ? last : current - 1,
			Home: 0,
			End: last,
		};
		const index = target[event.key];
		const next = index === undefined ? undefined : tabs[index];
		if (index === undefined || !next) return;
		event.preventDefault();
		onSelect(next.key);
		stripRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[index]?.focus();
	};

	return (
		<ButtonGroup
			variant="ghost"
			role="tablist"
			aria-label={label}
			onKeyDown={onKeyDown}
			className="no-drag min-w-0 p-0"
		>
			<div
				ref={stripRef}
				onScroll={onScroll}
				onWheel={onWheel}
				className={cn(
					"no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain",
					tabStripFade(overflow),
				)}
			>
				{tabs.map((tab, index) => {
					const selected = tab.key === active;
					const surface = tabSurface(selected);
					return (
						<div
							key={tab.key}
							{...surface}
							className={cn(
								TAB_SHELL_CLASS,
								surface.className,
								index > 0 && !selected && tabs[index - 1]?.key !== active && TAB_DIVIDER_CLASS,
							)}
						>
							<button
								type="button"
								role="tab"
								aria-selected={selected}
								tabIndex={selected ? 0 : -1}
								onClick={() => onSelect(tab.key)}
								className={cn(TAB_BUTTON_CLASS, "whitespace-nowrap pr-3")}
							>
								{tab.label}
							</button>
						</div>
					);
				})}
			</div>
		</ButtonGroup>
	);
}
