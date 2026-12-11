import { forwardRef, type JSX } from "react";
import type { WindowControlButtonProps, WindowControlKind } from "@vetta-org/theme-sdk/app-shell";
import { cn } from "@vetta-org/ui/utils";

/** 与界面其余图标同为 Solar 线性；形状沿用 Windows 的约定：横线、方框、叠放的两个方框、叉。 */
const WINDOW_CONTROL_ICONS: Record<WindowControlKind, string> = {
	close: "icon-[solar--close-linear]",
	maximize: "icon-[solar--stop-linear]",
	minimize: "icon-[solar--minus-linear]",
	restore: "icon-[solar--copy-linear]",
};

export const WindowControlButton = forwardRef<HTMLButtonElement, WindowControlButtonProps>(
	function WindowControlButton({ className, control, iconClassName, onClick, ...props }, ref): JSX.Element {
		return (
			<button
				ref={ref}
				type="button"
				onClick={(event) => {
					onClick?.(event);
					if (!event.defaultPrevented) control.action();
				}}
				title={control.label}
				aria-label={control.label}
				className={cn(
					"flex h-8 w-11 items-center justify-center rounded-md text-foreground transition-colors hover:bg-accent/50 active:opacity-70",
					control.kind === "close" && "hover:bg-destructive hover:text-destructive-foreground",
					className,
				)}
				{...props}
			>
				<span className={cn(WINDOW_CONTROL_ICONS[control.kind], "size-3.5", iconClassName)} />
			</button>
		);
	},
);
