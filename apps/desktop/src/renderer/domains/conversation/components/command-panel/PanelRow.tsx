import { motion } from "motion/react";
import type { ReactNode } from "react";

/** 斜杠面板里的一行。置灰的行仍可悬停、占键盘序号，只是点不动。 */
export function PanelRow({
	index,
	active,
	disabled,
	title,
	onHover,
	onSelect,
	children,
}: {
	index: number;
	active: boolean;
	disabled?: boolean;
	title?: string;
	onHover: (index: number) => void;
	onSelect: () => void;
	children: ReactNode;
}): JSX.Element {
	return (
		<button
			type="button"
			data-index={index}
			aria-disabled={disabled || undefined}
			title={title}
			onMouseEnter={() => onHover(index)}
			onClick={disabled ? undefined : onSelect}
			className={`relative flex h-8 w-full items-center gap-2 px-4 text-left transition-colors ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
			style={{ background: active ? "color-mix(in srgb, var(--primary) 9%, transparent)" : "transparent" }}
		>
			{active && (
				<motion.span
					layoutId="command-panel-active-marker"
					className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-primary"
					transition={{ type: "spring", stiffness: 500, damping: 32 }}
				/>
			)}
			{children}
		</button>
	);
}
