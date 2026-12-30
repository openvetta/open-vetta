import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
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
	/** 会话全名：标签上只写「对话」，全名放在悬停提示里。 */
	readonly sessionTitle: string;
	/** 第一个标签里「对话」前面的「项目 / 分支 /」。 */
	readonly sessionCrumb?: ReactNode;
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
	readonly labels: {
		readonly tabList: string;
		readonly session: string;
		readonly add: string;
		readonly close: string;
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

/**
 * 标签排在一条 ButtonGroup 胶囊里，材质、分隔线与选中底色都和右上角的按钮组相同，不另画边框。
 * 一格里有「切换」和「关闭」两个按钮，ButtonGroupItem 只能是单个按钮，所以格子自己画同一套状态。
 */
const TAB_SHELL_CLASS = cn(
	"group/tab relative flex min-w-0 shrink rounded-full transition-colors hover:bg-foreground/[0.07] data-[active]:bg-foreground/[0.1]",
	"before:pointer-events-none before:absolute before:top-1/2 before:-left-px before:h-3.5 before:w-px before:-translate-y-1/2 before:bg-foreground/15 first:before:hidden",
	// 选中、悬停的底色会贴着分隔线，两侧的线一起隐藏。
	"data-[active]:before:opacity-0 [[data-active]+&]:before:opacity-0 hover:before:opacity-0 [:hover+&]:before:opacity-0",
);

const TAB_BUTTON_CLASS =
	"flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-full pl-3 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring aria-selected:text-foreground";

/** 放不下时在右缘渐隐，不加省略号。渐隐落在文字后的留白上，放得下的文字不会被淡掉。 */
function TabLabel({ children }: { readonly children: string }): JSX.Element {
	return (
		<span className="min-w-0 flex-1 overflow-hidden whitespace-nowrap text-left [mask-image:linear-gradient(to_right,#000_calc(100%-1rem),transparent)]">
			<span className="pr-4">{children}</span>
		</span>
	);
}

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
				<ButtonGroupItem
					title={label}
					aria-label={label}
					icon={<span aria-hidden className="icon-[mdi--plus] h-4 w-4" />}
				/>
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

/** 独立模式的顶栏标签：第一个是会话（不能关闭），后面是活动面板的标签卡，末尾是添加。 */
export function StandaloneTabsView({
	sessionTitle,
	sessionCrumb,
	sessionStatus,
	tabs,
	active,
	addable,
	onSelect,
	onClose,
	onAdd,
	labels,
}: StandaloneTabsViewProps): JSX.Element {
	const statusLabel =
		sessionStatus === "waiting" ? labels.waiting : sessionStatus === "running" ? labels.running : undefined;
	return (
		<div className="group/standalone-tabs no-drag flex min-w-0 items-center gap-2">
			<ButtonGroup blur={false} data-chrome-group role="tablist" aria-label={labels.tabList} className="min-w-0">
				<div data-active={active === null || undefined} className={cn(TAB_SHELL_CLASS, "max-w-[360px]")}>
					{/* 按钮的点击范围铺满整格，点项目名也是切回对话；分支徽标自己开回点击，菜单照常可用。 */}
					<div className="pointer-events-none flex min-w-0 pl-3 empty:hidden">{sessionCrumb}</div>
					<button
						type="button"
						role="tab"
						aria-selected={active === null}
						title={sessionTitle}
						onClick={() => onSelect(null)}
						className={cn(
							TAB_BUTTON_CLASS,
							"flex-none pr-3 after:absolute after:inset-0 after:rounded-full [:not(:empty)+&]:pl-2",
						)}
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
						<span className="whitespace-nowrap">{labels.session}</span>
					</button>
				</div>
				{tabs.map((tab) => (
					<div
						key={tab.key}
						data-active={active === tab.key || undefined}
						className={cn(TAB_SHELL_CLASS, "min-w-[72px] max-w-[180px]")}
					>
						<button
							type="button"
							role="tab"
							aria-selected={active === tab.key}
							title={tab.label}
							onClick={() => onSelect(tab.key)}
							onAuxClick={(event) => {
								if (event.button === 1) onClose(tab.key);
							}}
							className={cn(TAB_BUTTON_CLASS, "pr-6")}
						>
							{tab.icon != null ? <TabIcon icon={tab.icon} /> : null}
							<TabLabel>{tab.label}</TabLabel>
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
							className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground opacity-0 outline-none transition-[opacity,color,background-color] hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-ring group-hover/tab:opacity-100 group-data-[active]/tab:opacity-100"
						>
							<span aria-hidden className="icon-[mdi--close] h-3.5 w-3.5" />
						</button>
					</div>
				))}
			</ButtonGroup>
			{/* 悬浮标签栏、键盘聚焦或菜单打开时才出现；始终占位，出现时标签不挪动。 */}
			{addable.length > 0 ? (
				<ButtonGroup
					blur={false}
					data-chrome-group
					className="shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover/standalone-tabs:opacity-100 has-[[data-state=open]]:opacity-100"
				>
					<AddTabMenu label={labels.add} entries={addable} onAdd={onAdd} />
				</ButtonGroup>
			) : null}
		</div>
	);
}
