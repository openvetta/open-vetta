import { useShortcutBindings } from "@shared/hooks/useShortcutBinding";
import { formatShortcut } from "@shared/lib/platform";
import { getEffectiveShortcut } from "@shared/lib/shortcuts";
import { cn } from "@shared/lib/utils";
import { MAIN_SPACE, moveSpaceBefore, spaceEditorAtom, spacesAtom } from "@shared/store/spaces";
import { useNavigate } from "@tanstack/react-router";
import { MENU_REORDER_KEYSHORTCUTS, MenuDropLine, ScrollFade, useMenuReorder } from "@vetta-org/theme-ui/shared";
import { VettaKbd } from "@vetta-org/theme-ui/shared/VettaKbd";
import { RunningPulseDot } from "@vetta-org/theme-ui/sidebar/RunningPulseDot";
import { SessionStatusIcon } from "@vetta-org/theme-ui/sidebar/SessionStatusIcon";
import { WaitingPulseBadge } from "@vetta-org/theme-ui/sidebar/WaitingPulseBadge";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@vetta-org/ui/dropdown-menu";
import { GlassButton } from "@vetta-org/ui/glass-button";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { useSpaceNavigation } from "../../hooks/useSpaceNavigation";
import { spaceActivityAtom } from "../../store/space-activity-atom";

/** 菜单打开时把当前空间滚到列表中间，排在后面的也能一眼看到。 */
function revealSelected(list: HTMLDivElement | null): void {
	const row = list?.querySelector<HTMLElement>('[role="menuitemradio"][data-state="checked"]');
	if (list && row) list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
}

/** 一个工作空间在切换列表里的展示数据。 */
interface SpaceListItem {
	id: string;
	name: string;
}

/**
 * Solar 的 chevrons-up-down-bold。它从图标库 1.2.18 起才有，而升级会改动已在用的两百多枚图标，所以只内嵌这一枚；
 * 以后升级图标库时换回 `icon-[solar--chevrons-up-down-bold]`。
 */
function ChevronsUpDownIcon({ className }: { className?: string }): JSX.Element {
	return (
		<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
			<path d="M17.4697 14.4697C17.7626 14.1768 18.2373 14.1768 18.5302 14.4697C18.823 14.7626 18.8231 15.2374 18.5302 15.5302L12.5302 21.5302C12.2374 21.8231 11.7626 21.823 11.4697 21.5302L5.46967 15.5302C5.17678 15.2373 5.17678 14.7626 5.46967 14.4697C5.76256 14.1768 6.23732 14.1768 6.53022 14.4697L11.9999 19.9394L17.4697 14.4697Z" />
			<path d="M11.4697 2.46967C11.7626 2.17678 12.2373 2.17678 12.5302 2.46967L18.5302 8.46967C18.823 8.76257 18.8231 9.23736 18.5302 9.53022C18.2374 9.82307 17.7626 9.823 17.4697 9.53022L11.9999 4.06049L6.53022 9.53022C6.23736 9.82307 5.76257 9.823 5.46967 9.53022C5.17678 9.23732 5.17678 8.76256 5.46967 8.46967L11.4697 2.46967Z" />
		</svg>
	);
}

/** 侧边栏底部居中的胶囊：显示当前工作空间，点开切换、拖动排序、新建或进入设置。名称过长时截断，不会挤到两侧按钮。 */
export function SpaceSwitcher(): JSX.Element {
	const { t } = useTranslation("project");
	const [state, setSpaces] = useAtom(spacesAtom);
	const switchSpace = useSpaceNavigation();
	const editSpace = useSetAtom(spaceEditorAtom);
	const navigate = useNavigate();
	const bindings = useShortcutBindings();
	const activity = useAtomValue(spaceActivityAtom);
	const main: SpaceListItem = { id: MAIN_SPACE, name: t("spaces.main") };
	const items: SpaceListItem[] = [main, ...state.spaces];
	const current = items.find(({ id }) => id === state.selected) ?? main;

	const reorder = useMenuReorder(
		state.spaces.map(({ id }) => id),
		(id, beforeId) => setSpaces((current) => moveSpaceBefore(current, id, beforeId)),
	);
	const reorderHint = t("sidebar.view.sectionReorderHint", { keys: `${formatShortcut("alt")} ↑/↓` });

	const countLabelOf = (status: "waiting" | "running", count: number): string =>
		status === "waiting" ? t("spaces.activity.waiting", { count }) : t("spaces.activity.running", { count });
	const withStatus = (name: string, totals: { running: number; waiting: number } | undefined): string => {
		const label = statusLabel(statusOf(totals), totals, countLabelOf);
		return label ? `${name} · ${label}` : name;
	};
	// 当前空间的动静在会话列表里就看得到；胶囊只替收在菜单里的其他空间点灯。
	const others = summarize(items.filter(({ id }) => id !== current.id).map(({ id }) => activity.get(id)));
	const othersStatus = statusOf(others);
	const othersLabel = statusLabel(othersStatus, others, countLabelOf);

	return (
		<div className="flex min-w-0 flex-1 items-center justify-center">
			<DropdownMenu modal={false}>
				<DropdownMenuTrigger asChild>
					<GlassButton
						className="no-drag max-w-full shrink px-3.5 font-semibold"
						aria-label={[t("spaces.settingsTitle"), current.name, othersLabel].filter(Boolean).join(" · ")}
						title={othersLabel ? `${current.name}\n${t("spaces.otherActivity", { status: othersLabel })}` : current.name}
						trailing={
							<span className="relative flex shrink-0 items-center justify-center">
								<ChevronsUpDownIcon className="size-3" />
								<StatusBadge status={othersStatus} />
							</span>
						}
					>
						{current.name}
					</GlassButton>
				</DropdownMenuTrigger>
				<DropdownMenuContent side="top" align="center" className="w-max min-w-44 max-w-64">
					{/* 只滚动列表，新建与设置始终可见；不显示滚动条，靠上下边缘渐隐提示还有更多。 */}
					<DropdownMenuRadioGroup value={current.id} onValueChange={(id) => void switchSpace(id)}>
						<ScrollFade
							edges="both"
							onScrollRef={revealSelected}
							className="relative max-h-[min(272px,50vh)] overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
						>
							{items.map((space, index) => {
								// Ctrl+1..9 对应完整顺序里的前 9 个工作空间，更多的没有快捷键可用。
								const status = statusOf(activity.get(space.id));
								const shortcut = index < 9 ? getEffectiveShortcut(`switch-space-${index + 1}`, bindings) : "";
								// 主工作空间固定在最前；只有一个自建空间时没有顺序可调。
								const sortIndex = state.spaces.length > 1 ? index - 1 : -1;
								const sortable = sortIndex >= 0;
								const dropEdge = sortable ? reorder.dropEdge(sortIndex) : null;
								return (
									<DropdownMenuRadioItem
										{...(sortable ? reorder.itemProps(sortIndex) : undefined)}
										key={space.id}
										value={space.id}
										indicatorSide="start"
										className={cn("min-h-8 gap-2.5", sortable && reorder.isDragging(sortIndex) && "opacity-40")}
										title={sortable ? `${space.name}\n${reorderHint}` : undefined}
										aria-label={withStatus(space.name, activity.get(space.id))}
										aria-keyshortcuts={[shortcut, sortable && MENU_REORDER_KEYSHORTCUTS].filter(Boolean).join(" ") || undefined}
									>
										{dropEdge ? <MenuDropLine className={dropEdge === "top" ? "top-0" : "bottom-0"} /> : null}
										<span className="min-w-0 flex-1 truncate">{space.name}</span>
										{status === "idle" ? null : (
											<SessionStatusIcon
												active={false}
												running={status === "running"}
												scheduled={false}
												waiting={status === "waiting"}
											/>
										)}
										{shortcut ? <VettaKbd keys={shortcut} variant="plain" className="text-muted-foreground" /> : null}
									</DropdownMenuRadioItem>
								);
							})}
						</ScrollFade>
					</DropdownMenuRadioGroup>
					<DropdownMenuSeparator />
					{/* 图标与上面的选中标记同列，文字才能对齐。 */}
					<DropdownMenuItem className="min-h-8 gap-1.5" onSelect={() => editSpace({})}>
						<span aria-hidden="true" className="icon-[solar--add-circle-linear] -ml-0.5 size-4 shrink-0" />
						{t("spaces.new")}
					</DropdownMenuItem>
					<DropdownMenuItem
						className="min-h-8 gap-1.5"
						onSelect={() => void navigate({ to: "/settings/$tab", params: { tab: "spaces" } })}
					>
						<span aria-hidden="true" className="icon-[solar--settings-linear] -ml-0.5 size-4 shrink-0" />
						{t("spaces.spaceSettings")}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

type SpaceStatus = "waiting" | "running" | "idle";

/** 有等待就是等待（画面上的问号优先），其次是运行；两者都没有就是空闲。 */
function statusOf(totals: { running: number; waiting: number } | undefined): SpaceStatus {
	if (!totals) return "idle";
	if (totals.waiting > 0) return "waiting";
	if (totals.running > 0) return "running";
	return "idle";
}

/** 把若干空间的状态收成一个：任何一个在等人就算等待，否则任何一个在跑就算运行。 */
function summarize(totals: readonly ({ running: number; waiting: number } | undefined)[]): {
	running: number;
	waiting: number;
} {
	let running = 0;
	let waiting = 0;
	for (const entry of totals) {
		running += entry?.running ?? 0;
		waiting += entry?.waiting ?? 0;
	}
	return { running, waiting };
}

/** 状态对应的悬停文案；空闲时没有文案。 */
function statusLabel(
	status: SpaceStatus,
	totals: { running: number; waiting: number } | undefined,
	countLabelOf: (status: "waiting" | "running", count: number) => string,
): string | undefined {
	if (status === "waiting") return countLabelOf("waiting", totals?.waiting ?? 0);
	if (status === "running") return countLabelOf("running", totals?.running ?? 0);
	return undefined;
}

/** 胶囊箭头右上角的状态角标：问号优先，其次运行点；与项目行相同的呼吸样式。 */
function StatusBadge({ status }: { status: SpaceStatus }): JSX.Element | null {
	if (status === "waiting") return <WaitingPulseBadge />;
	return status === "running" ? <RunningPulseDot /> : null;
}
