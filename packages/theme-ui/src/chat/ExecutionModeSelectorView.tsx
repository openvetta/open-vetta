import type { JSX } from "react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@vetta-org/ui/dropdown-menu";
import { cn } from "@vetta-org/ui/utils";
import { ThemeSurface } from "../appearance/ThemeSurface";

export interface ExecutionModeOptionView {
	readonly mode: string;
	readonly icon: string;
	readonly label: string;
	readonly title: string;
	readonly disabled: boolean;
	readonly selected: boolean;
}

/** 「把当前模式设为默认」；默认值与当前会话的模式是两回事，改它不影响当前选择。 */
export interface ExecutionModeDefaultView {
	/** 目前的默认模式，对应选项旁会带 `badge`。 */
	readonly mode: string;
	readonly badge: string;
	readonly actionLabel: string;
	readonly actionTitle: string;
	readonly disabled: boolean;
	readonly onSetDefault: () => void;
}

export interface ExecutionModeSelectorViewProps {
	readonly open: boolean;
	readonly disabled: boolean;
	readonly selectedOption: ExecutionModeOptionView;
	readonly options: readonly ExecutionModeOptionView[];
	/** 不传时菜单里没有默认标记和「设为默认」。 */
	readonly defaultMode?: ExecutionModeDefaultView;
	readonly className?: string;
	/** 始终显示模式名。默认只在宽容器里显示、窄了只留图标；放在弹窗底栏这类没有容器查询的位置时要打开。 */
	readonly showLabel?: boolean;
	/** 弹出菜单与触发器的对齐边。 */
	readonly contentAlign?: "start" | "end";
	readonly classNames?: {
		readonly root?: string;
		readonly trigger?: string;
		readonly content?: string;
		readonly contentInner?: string;
		readonly item?: string;
	};
	readonly onOpenChange: (open: boolean) => void;
	readonly onSelect: (mode: string) => void;
}

export function ExecutionModeSelectorView({
	open,
	disabled,
	selectedOption,
	options,
	defaultMode,
	className,
	showLabel = false,
	contentAlign = "start",
	classNames,
	onOpenChange,
	onSelect,
}: ExecutionModeSelectorViewProps): JSX.Element {
	return (
		<div className={cn("ml-1 min-w-0", className, classNames?.root)}>
			{/* 会嵌在模型菜单的底栏里：modal 会让外层菜单失去响应并触发整页样式重算。 */}
			<DropdownMenu open={open} modal={false} onOpenChange={disabled ? undefined : onOpenChange}>
				<DropdownMenuTrigger asChild>
					<button
						type="button"
						disabled={disabled}
						title={selectedOption.title}
						className={cn(
							// 窄容器只保留图标（title 仍可悬停查看模式名），宽了再显示文案
							"no-drag flex h-7 max-w-full min-w-0 items-center rounded-lg text-[12px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-40",
							showLabel ? "gap-1.5 px-2" : "gap-1 px-1.5 @[22rem]:gap-1.5 @[22rem]:px-2",
							open
								? "bg-accent text-foreground"
								: "text-foreground hover:bg-accent/60",
							classNames?.trigger,
						)}
					>
						<span className={cn(selectedOption.icon, "h-3.5 w-3.5 shrink-0")} />
						<span
							className={cn(
								"min-w-0 max-w-[5.5rem] truncate",
								showLabel ? "inline" : "hidden @[22rem]:inline",
							)}
						>
							{selectedOption.label}
						</span>
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent
					side="top"
					align={contentAlign}
					// 指针掠过外层菜单的条目时焦点会被它抢走，不能因此把这个菜单关掉。
					onFocusOutside={(event) => event.preventDefault()}
					className={cn("p-0", classNames?.content)}
				>
					<div className="relative rounded-[inherit]">
						<ThemeSurface slot="chat.executionModeMenu" />
						<div className={cn("relative z-10 rounded-[inherit] p-1", classNames?.contentInner)}>
							<DropdownMenuRadioGroup value={selectedOption.mode} onValueChange={onSelect}>
								{options.map((option) => (
									<DropdownMenuRadioItem
										key={option.mode}
										value={option.mode}
										title={option.title}
										disabled={option.disabled}
										// 禁用项仍要能悬停，title 里写着不可用的原因。
										className={cn("data-disabled:pointer-events-auto", classNames?.item)}
									>
										<span aria-hidden="true" className={cn(option.icon, "size-3.5 shrink-0")} />
										<span className="truncate">{option.label}</span>
										{defaultMode?.mode === option.mode ? (
											<span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
												{defaultMode.badge}
											</span>
										) : null}
									</DropdownMenuRadioItem>
								))}
							</DropdownMenuRadioGroup>
							{defaultMode ? (
								<>
									<DropdownMenuSeparator />
									<DropdownMenuItem
										title={defaultMode.actionTitle}
										disabled={defaultMode.disabled}
										// 留在菜单里，让用户看到默认标记移到了新的选项上。
										onSelect={(event) => {
											event.preventDefault();
											defaultMode.onSetDefault();
										}}
										className={classNames?.item}
									>
										<span aria-hidden="true" className="icon-[solar--pin-linear] size-3.5 shrink-0" />
										<span className="truncate">{defaultMode.actionLabel}</span>
									</DropdownMenuItem>
								</>
							) : null}
						</div>
					</div>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
