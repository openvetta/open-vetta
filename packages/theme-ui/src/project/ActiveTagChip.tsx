import type { JSX } from "react";

export interface ActiveTagChipProps {
	label: string;
	color?: string;
	clearLabel: string;
	onClear: () => void;
}

/** 生效中的标签筛选；点击清除。 */
export function ActiveTagChip({ label, color, clearLabel, onClear }: ActiveTagChipProps): JSX.Element {
	return (
		<button
			type="button"
			title={clearLabel}
			aria-label={clearLabel}
			onClick={onClear}
			className="flex h-6 min-w-0 items-center gap-1.5 rounded-full bg-foreground/[0.06] px-2 text-[12px] text-foreground transition-colors hover:bg-foreground/[0.1]"
		>
			<span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
			<span className="truncate">{label}</span>
			<span aria-hidden="true" className="icon-[solar--close-circle-linear] size-3 shrink-0 opacity-60" />
		</button>
	);
}
