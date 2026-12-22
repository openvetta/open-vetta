import type { ReactNode } from "react";

/** 斜杠面板里的一行，高亮只靠底色的 CSS 过渡。置灰的行仍可悬停、占键盘序号，只是点不动。 */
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
			data-active={active || undefined}
			className={`flex h-8 w-full items-center gap-2 px-4 text-left transition-colors duration-150 ease-out motion-reduce:transition-none ${active ? "bg-primary/[0.09]" : "bg-transparent"} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
		>
			{children}
		</button>
	);
}
