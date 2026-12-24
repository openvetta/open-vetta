import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@vetta-org/ui";
import { ChevronIcon } from "./icons";

export interface CommitActionExtra {
	id: string;
	label: string;
	onSelect: () => void;
	disabled?: boolean;
}

/**
 * 「提交」：一颗主键 + 紧贴的下拉，都是宿主的 Button。
 *
 * 面板与顶栏气泡共用同一个组件，而不是各写一遍同一串 class——两处的按钮必须长得一模一样，
 * 复制粘贴只会在下一次改动时悄悄分叉。主键负责最常做的事（无暂存时连「全部暂存」一起做），
 * 下拉装其余提交方式（提交并推送、修补上次提交……）。
 */
export function CommitActionRow({
	label,
	moreLabel,
	canCommit,
	busy = false,
	disabledReason,
	extras,
	onCommit,
}: {
	/** 主键文案。 */
	label: string;
	/** 下拉键的悬浮提示与无障碍名称。 */
	moreLabel: string;
	canCommit: boolean;
	/** 有操作正在进行：下拉先关掉，避免连点造成两次提交。 */
	busy?: boolean;
	/** 主键不可用的原因，作为悬浮提示。 */
	disabledReason?: string | null;
	extras: readonly CommitActionExtra[];
	onCommit: () => void;
}): JSX.Element {
	// 能提交时用主题色；写好说明之前退成次级底色。两半始终同一种外观，读成一个按钮。
	const variant = canCommit ? "primary" : "secondary";

	return (
		<div className="flex min-w-0 items-stretch">
			<Button
				type="button"
				variant={variant}
				size="sm"
				disabled={!canCommit}
				title={disabledReason ?? undefined}
				onClick={onCommit}
				className="min-w-0 flex-1 rounded-r-none px-3 text-[12px]"
			>
				<span className="truncate">{label}</span>
			</Button>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button
						type="button"
						variant={variant}
						size="icon-sm"
						disabled={busy}
						title={moreLabel}
						aria-label={moreLabel}
						className="w-6 rounded-l-none border-l-background/25"
					>
						<ChevronIcon className="size-3.5" />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" data-vetta-plugin-root="git">
					{extras.map((extra) => (
						<DropdownMenuItem key={extra.id} disabled={extra.disabled} onSelect={extra.onSelect}>
							{extra.label}
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
