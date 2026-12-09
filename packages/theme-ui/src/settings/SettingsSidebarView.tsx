import { type JSX, useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@vetta-org/ui";

export interface SettingsSidebarChildItem {
	readonly key: string;
	readonly label: string;
	readonly icon: string;
	readonly iconUrl?: string;
	readonly title?: string;
}

export interface SettingsSidebarTabItem {
	readonly beta?: boolean;
	readonly icon: string;
	/** 图标底衬的 token 类（如 `bg-settings-icon-1`）；图标用白前景压在上面，不给则平铺图标。 */
	readonly iconBackgroundClass?: string;
	readonly key: string;
	readonly label: string;
	readonly title?: string;
	/** 可就地展开的下级入口；有值时点该行会在进入页面的同时就地展开。 */
	readonly children?: readonly SettingsSidebarChildItem[];
}

export interface SettingsSidebarGroup {
	readonly key: string;
	/** 分组标题；缺省表示不显示标题的尾段（如「更多选项」），宽态只用留白与上方组隔开。 */
	readonly label?: string;
	readonly items: readonly SettingsSidebarTabItem[];
}

export interface SettingsSidebarViewProps {
	readonly activeTab: string;
	readonly betaBadgeLabel: string;
	readonly narrow: boolean;
	readonly onSelectTab: (tab: string) => void;
	readonly onTabIntent?: (tab: string) => void;
	/** 下级入口不是设置标签，导航由宿主决定。 */
	readonly onSelectChild?: (key: string) => void;
	/** 当前正在显示的下级入口；它所属的标签会自动展开并高亮该项。 */
	readonly activeChildKey?: string;
	readonly groups: readonly SettingsSidebarGroup[];
}

function IconTile({ item }: { item: SettingsSidebarTabItem }): JSX.Element {
	if (!item.iconBackgroundClass) return <span className={cn(item.icon, "h-4 w-4 shrink-0")} />;
	return (
		<span
			className={cn(
				"flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white",
				item.iconBackgroundClass,
			)}
		>
			<span className={cn(item.icon, "h-3.5 w-3.5")} />
		</span>
	);
}

/** 下级入口没有自带底色，按 key 稳定取一个，增删插件时其余入口的颜色不跟着串位；
 * 降到六成不透明度，比上级图标低一档饱和度，不和上级抢视线。 */
const CHILD_ICON_BACKGROUNDS = [
	"bg-settings-icon-1/60",
	"bg-settings-icon-2/60",
	"bg-settings-icon-3/60",
	"bg-settings-icon-4/60",
	"bg-settings-icon-5/60",
	"bg-settings-icon-6/60",
	"bg-settings-icon-7/60",
	"bg-settings-icon-8/60",
] as const;

function childIconBackground(key: string): string {
	let hash = 0;
	for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
	return CHILD_ICON_BACKGROUNDS[Math.abs(hash) % CHILD_ICON_BACKGROUNDS.length];
}

function ChildIcon({ item }: { item: SettingsSidebarChildItem }): JSX.Element {
	return (
		<span
			className={cn(
				"flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white",
				childIconBackground(item.key),
			)}
		>
			{item.iconUrl ? (
				// 插件图片自带颜色，压成白色剪影才和其他白前景图标一致。
				<img src={item.iconUrl} alt="" className="h-3.5 w-3.5 object-contain brightness-0 invert" />
			) : (
				<span className={cn(item.icon, "h-3.5 w-3.5")} />
			)}
		</span>
	);
}

/** 渐隐高度：够看出「上/下还有内容」，又不吃掉整行。 */
const FADE_SIZE = 24;

type FadeEdges = { top: boolean; bottom: boolean };

/**
 * 隐藏滚动条的纵向滚动容器，用顶部/底部渐隐提示还能往哪边滚。
 * 用 mask 而不是叠色块，换主题后不会露出色差；只在该方向真有内容时才淡出，避免无端吃掉首尾行。
 */
function useFadeEdges(): {
	ref: React.RefObject<HTMLElement | null>;
	sync: () => void;
	maskImage: string | undefined;
} {
	const ref = useRef<HTMLElement | null>(null);
	const [edges, setEdges] = useState<FadeEdges>({ top: false, bottom: false });

	const sync = useCallback(() => {
		const el = ref.current;
		if (!el) return;
		const top = el.scrollTop > 4;
		const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > 4;
		setEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
	}, []);

	// 展开/收起下级入口会改变内容高度，光靠 onScroll 追不上，连内容一起观察。
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		sync();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(sync);
		observer.observe(el);
		for (const child of Array.from(el.children)) observer.observe(child);
		return () => observer.disconnect();
	}, [sync]);

	let maskImage: string | undefined;
	if (edges.top || edges.bottom) {
		const start = edges.top ? `transparent, black ${FADE_SIZE}px` : "black, black";
		const end = edges.bottom ? `black calc(100% - ${FADE_SIZE}px), transparent` : "black, black";
		maskImage = `linear-gradient(to bottom, ${start}, ${end})`;
	}
	return { ref, sync, maskImage };
}

export function SettingsSidebarView({
	activeTab,
	betaBadgeLabel,
	narrow,
	onSelectTab,
	onTabIntent,
	onSelectChild,
	activeChildKey,
	groups,
}: SettingsSidebarViewProps): JSX.Element {
	// 展开态不是独立状态，而是「当前停在这个标签里」的表现：选中即展开，切走即收起。
	// 深链直接进到某个下级入口时也一样——它所属的标签就是当前标签。
	const allItems = groups.flatMap((group) => group.items);
	const activeParentKey = activeChildKey
		? (allItems.find((item) => item.children?.some((child) => child.key === activeChildKey))?.key ?? null)
		: null;

	const { ref, sync, maskImage } = useFadeEdges();
	// 就地展开的下级入口永远在这一列的最末（「更多选项」）：窗口不高时展开完还在可视区
	// 之外，看着像没展开。展开那一刻把导航滚到底，把刚展开的清单顶出来。
	const expandableParent = allItems.find(
		(item) => (item.children?.length ?? 0) > 0 && (activeTab === item.key || activeParentKey === item.key),
	);
	const expandedParentKey = narrow ? undefined : expandableParent?.key;

	useEffect(() => {
		if (!expandedParentKey) return;
		const el = ref.current;
		if (!el) return;
		const frame = requestAnimationFrame(() => {
			el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
		});
		return () => cancelAnimationFrame(frame);
	}, [expandedParentKey, ref]);

	return (
		<div className={cn("settings-sidebar-surface flex min-h-0 shrink-0 flex-col", narrow ? "w-14" : "w-[200px]")}>
			{/* 侧栏不再顶一个「设置」大标题，只留一道拖拽条，入口贴着窗口控制按钮开始。 */}
			<div className="drag-region h-1 shrink-0" />
			<nav
				ref={ref}
				onScroll={sync}
				style={maskImage ? { maskImage, WebkitMaskImage: maskImage } : undefined}
				// no-scrollbar：全局 overlay 滚动条规则无 layer，Tailwind 的 hidden 压不过它。
				className={cn(
					"no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto pb-8",
					narrow ? "px-2" : "px-2.5",
				)}
			>
				{groups.map((group, groupIndex) => (
					<div key={group.key} className="flex flex-col">
						{/* 窄侧栏读不下组标题，只靠分隔线分组；宽态没有标题的尾段（「更多选项」）只靠留白与上方组隔开。 */}
						{groupIndex > 0 &&
							(narrow ? (
								<div className="mx-1 my-1.5 border-t border-border/60" />
							) : !group.label ? (
								<div className="h-3" />
							) : null)}
						{!narrow && group.label && (
							<p className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">
								{group.label}
							</p>
						)}
						<div className="flex flex-col gap-px">
							{group.items.map((item) => {
								// 窄侧栏没有文字位置，展开的清单读不出来，此时只保留「点进页面」。
								const expandable = !narrow && (item.children?.length ?? 0) > 0;
								const expanded =
									expandable && (activeTab === item.key || activeParentKey === item.key);
								return (
									<div key={item.key} className="flex flex-col">
										<div
											className={cn(
												"flex items-center rounded-lg text-[13px] font-medium transition-colors",
												activeTab === item.key
													? "bg-accent text-foreground"
													: "text-foreground hover:bg-accent/50",
											)}
										>
											<button
												type="button"
												title={item.title}
												aria-expanded={expandable ? expanded : undefined}
												// 进页面与展开清单合成一个动作：点行即导航，清单跟着选中态展开。
												onClick={() => onSelectTab(item.key)}
												onFocus={() => onTabIntent?.(item.key)}
												onMouseEnter={() => onTabIntent?.(item.key)}
												className={cn(
													"flex min-w-0 flex-1 items-center rounded-lg outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
													narrow ? "justify-center px-0 py-1.5" : "gap-2.5 py-1 ps-2 pe-2.5",
												)}
											>
												<IconTile item={item} />
												{!narrow && (
													<span className="flex-1 truncate text-left">{item.label}</span>
												)}
												{!narrow && item.beta && (
													<span className="rounded-full border border-primary/40 px-1.5 py-px text-[9px] font-semibold uppercase leading-tight tracking-wide text-primary">
														{betaBadgeLabel}
													</span>
												)}
												{expandable && (
													<span
														aria-hidden
														className={cn(
															"icon-[solar--alt-arrow-down-linear] h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
															expanded && "rotate-180",
														)}
													/>
												)}
											</button>
										</div>
										{expanded && (
											// 上级行 ps-2 + 图标 w-5 + gap-2.5 = 38px 处是上级文字起点；这里 30px + 按钮 ps-2，
											// 让下级图标正好落在上级文字的左缘。
											<div className="mt-px flex flex-col gap-px ps-7.5">
												{item.children?.map((child) => (
													<button
														key={child.key}
														type="button"
														title={child.title ?? child.label}
														aria-current={child.key === activeChildKey ? "page" : undefined}
														onClick={() => onSelectChild?.(child.key)}
														className={cn(
															"flex min-w-0 items-center gap-2.5 rounded-lg py-1 ps-2 pe-2.5 text-[12px] font-medium text-foreground outline-none transition-colors focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
															child.key === activeChildKey ? "bg-accent" : "hover:bg-accent/50",
														)}
													>
														<ChildIcon item={child} />
														<span className="min-w-0 flex-1 truncate text-left">{child.label}</span>
													</button>
												))}
											</div>
										)}
									</div>
								);
							})}
						</div>
					</div>
				))}
			</nav>
		</div>
	);
}
