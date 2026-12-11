import { forwardRef, type JSX } from "react";
import type { WindowControlButtonProps, WindowControlKind } from "@vetta-org/theme-sdk/app-shell";
import { ButtonGroupItem } from "@vetta-org/ui/button-group";
import { cn } from "@vetta-org/ui/utils";

/** 与界面其余图标同为 Solar 线性；形状沿用 Windows 的约定：横线、方框、叠放的两个方框、叉。 */
const WINDOW_CONTROL_ICONS: Record<WindowControlKind, string> = {
	close: "icon-[solar--close-linear]",
	maximize: "icon-[solar--stop-linear]",
	minimize: "icon-[solar--minus-linear]",
	restore: "icon-[solar--copy-linear]",
};

/** 与页头按钮组的项同一个按钮，只有关闭在悬停时换成危险色。 */
export const WindowControlButton = forwardRef<HTMLButtonElement, WindowControlButtonProps>(
	function WindowControlButton({ className, control, iconClassName, onClick, ...props }, ref): JSX.Element {
		return (
			<ButtonGroupItem
				ref={ref}
				onClick={(event) => {
					onClick?.(event);
					if (!event.defaultPrevented) control.action();
				}}
				title={control.label}
				aria-label={control.label}
				className={cn(
					control.kind === "close" && "hover:bg-destructive hover:text-destructive-foreground",
					className,
				)}
				icon={<span className={cn(WINDOW_CONTROL_ICONS[control.kind], "size-3.5", iconClassName)} />}
				{...props}
			/>
		);
	},
);
