import { Popover, PopoverContent, PopoverTrigger } from "@vetta-org/ui/popover";
import { cn } from "@vetta-org/ui/utils";
import { type JSX, type ReactNode, useState } from "react";
import { DEFAULT_PLUGIN_TAB_ICON, type HiddenTabEntryView } from "./PluginTabPickerView";

export interface StandaloneTabItem {
	readonly key: string;
	readonly label: string;
	readonly icon?: ReactNode;
	readonly badge?: number;
}

export interface StandaloneTabsViewProps {
	readonly sessionTitle: string;
	/** 会话不在前台时也要看得见的状态：正在运行，或停下来等用户处理。 */
	readonly sessionStatus: "idle" | "running" | "waiting";
	readonly tabs: readonly StandaloneTabItem[];
	/** 前台标签；null 表示会话。 */
	readonly active: string | null;
	/** 「+」菜单里还能添加的标签卡。 */
	readonly addable: readonly HiddenTabEntryView[];
	readonly onSelect: (key: string | null) => void;
	readonly onClose: (key: string) => void;
	readonly onAdd: (key: string) => void;
	/** 回到「对话 + 右侧面板」的分栏。 */
	readonly onExit: () => void;
	readonly labels: {
		readonly tabList: string;
		readonly add: string;
		readonly close: string;
		readonly exit: string;
		readonly running: string;
		readonly waiting: string;
	};
}

function TabIcon({ icon }: { readonly icon: ReactNode }): JSX.Element {
	if (typeof icon === "string") return <span aria-hidden className={cn(icon, "h-3.5 w-3.5 shrink-0")} />;
	return (
		<span
			aria-hidden
			className="flex h-3.5 w-3.5 shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full"
		>
			{icon}
		</span>
	);
}

function tabClass(active: boolean, className?: string): string {
	return cn(
		"flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-md px-2.5 text-[13px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-ring",
		active
			? "bg-foreground/10 font-semibold text-foreground"
			: "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
		className,
	);
}

/** 悬浮标签栏或键盘聚焦时才出现；始终占位，出现时标签不挪动。 */
const BAR_ACTION_CLASS =
	"flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none transition-[opacity,color,background-color] hover:bg-foreground/5 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-ring group-hover/standalone-tabs:opacity-100 data-[state=open]:opacity-100";

function AddTabMenu({
	label,
	entries,
	onAdd,
}: {
	readonly label: string;
	readonly entries: readonly HiddenTabEntryView[];
	readonly onAdd: (key: string) => void;
}): JSX.Element {
	const [open, setOpen] = useState(false);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button type="button" title={label} aria-label={label} className={BAR_ACTION_CLASS}>
					<span aria-hidden className="icon-[mdi--plus] h-4 w-4" />
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" sideOffset={6} className="max-h-80 w-56 gap-0 overflow-y-auto p-1.5">
				{entries.map((entry) => (
					<button
						key={entry.key}
						type="button"
						onClick={() => {
							setOpen(false);
							onAdd(entry.key);
						}}
						className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-muted-foreground hover:bg-muted"
					>
						<TabIcon icon={entry.icon ?? DEFAULT_PLUGIN_TAB_ICON} />
						<span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{entry.label}</span>
						{entry.subtitle && entry.subtitle !== entry.label ? (
							<span className="max-w-[45%] shrink-0 truncate text-[11px]">{entry.subtitle}</span>
						) : null}
					</button>
				))}
			</PopoverContent>
		</Popover>
	);
}

/** 独立模式的顶栏标签：第一个是会话（不能关闭），后面是活动面板的标签卡，末尾是添加与退出。 */
export function StandaloneTabsView({
	sessionTitle,
	sessionStatus,
	tabs,
	active,
	addable,
	onSelect,
	onClose,
	onAdd,
	onExit,
	labels,
}: StandaloneTabsViewProps): JSX.Element {
	const statusLabel =
		sessionStatus === "waiting" ? labels.waiting : sessionStatus === "running" ? labels.running : undefined;
	return (
		<div className="group/standalone-tabs no-drag flex min-w-0 items-center gap-1">
			<div role="tablist" aria-label={labels.tabList} className="flex min-w-0 items-center gap-1">
				<div className="flex min-w-0 max-w-[240px] shrink">
					<button
						type="button"
						role="tab"
						aria-selected={active === null}
						title={sessionTitle}
						onClick={() => onSelect(null)}
						className={tabClass(active === null)}
					>
						{statusLabel ? (
							<span
								role="img"
								aria-label={statusLabel}
								title={statusLabel}
								className={cn(
									"h-1.5 w-1.5 shrink-0 rounded-full",
									sessionStatus === "waiting" ? "bg-amber-400" : "vetta-live-dot bg-primary",
								)}
							/>
						) : null}
						<span className="min-w-0 truncate">{sessionTitle}</span>
					</button>
				</div>
				{tabs.map((tab) => (
					<div key={tab.key} className="relative flex min-w-[64px] max-w-[180px] shrink">
						<button
							type="button"
							role="tab"
							aria-selected={active === tab.key}
							title={tab.label}
							onClick={() => onSelect(tab.key)}
							onAuxClick={(event) => {
								if (event.button === 1) onClose(tab.key);
							}}
							className={tabClass(active === tab.key, "pr-7")}
						>
							{tab.icon != null ? <TabIcon icon={tab.icon} /> : null}
							<span className="min-w-0 truncate">{tab.label}</span>
							{tab.badge && tab.badge > 0 ? (
								<span className="shrink-0 text-[10px] font-semibold tabular-nums text-primary">
									{tab.badge > 99 ? "99+" : tab.badge}
								</span>
							) : null}
						</button>
						<button
							type="button"
							title={labels.close}
							aria-label={`${labels.close}: ${tab.label}`}
							onClick={() => onClose(tab.key)}
							className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
						>
							<span aria-hidden className="icon-[mdi--close] h-3.5 w-3.5" />
						</button>
					</div>
				))}
			</div>
			<div className="flex shrink-0 items-center">
				{addable.length > 0 ? <AddTabMenu label={labels.add} entries={addable} onAdd={onAdd} /> : null}
				<button type="button" title={labels.exit} aria-label={labels.exit} onClick={onExit} className={BAR_ACTION_CLASS}>
					<span aria-hidden className="icon-[solar--quit-full-screen-linear] h-4 w-4" />
				</button>
			</div>
		</div>
	);
}
