import type { JSX } from "react";

export interface ActivityStandaloneButtonProps {
	readonly label: string;
	readonly onClick: () => void;
}

/**
 * 活动面板标签栏上「添加」左侧、进入独立模式的按钮。悬浮标签栏（ActivityPanel.Header 的
 * `group/activity-tabs`）或键盘聚焦时才出现；始终占位，出现时标签不挪动。
 */
export function ActivityStandaloneButton({ label, onClick }: ActivityStandaloneButtonProps): JSX.Element {
	return (
		<button
			type="button"
			title={label}
			aria-label={label}
			onClick={onClick}
			className="mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-[opacity,color,background-color] last:mr-5 hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover/activity-tabs:opacity-100"
		>
			<span aria-hidden className="icon-[solar--full-screen-linear] h-4 w-4" />
		</button>
	);
}
