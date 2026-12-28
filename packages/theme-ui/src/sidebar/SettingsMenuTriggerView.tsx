import { forwardRef, type ComponentPropsWithoutRef, type JSX } from "react";
import { GlassButton } from "@vetta-org/ui/glass-button";
import { cn } from "@vetta-org/ui/utils";

export interface SettingsMenuTriggerViewProps extends ComponentPropsWithoutRef<"button"> {
	/** Claw 在线状态徽章，仅在线时展示。 */
	readonly clawOnline?: boolean;
	readonly clawTitle?: string;
	/** 当前是否停在设置页，用于高亮状态。 */
	readonly active?: boolean;
	readonly iconOnly?: boolean;
	readonly settingsFallbackLabel: string;
}

/** 侧边栏底部的设置按钮，点击后直接进入设置页。 */
export const SettingsMenuTriggerView = forwardRef<HTMLButtonElement, SettingsMenuTriggerViewProps>(
	function SettingsMenuTriggerView(
		{ className, clawOnline, clawTitle, active, iconOnly, settingsFallbackLabel, ...props },
		ref,
	): JSX.Element {
		const label = clawOnline && clawTitle ? `${settingsFallbackLabel} · ${clawTitle}` : settingsFallbackLabel;

		return (
			<GlassButton
				ref={ref}
				active={Boolean(active)}
				aria-label={label}
				title={label}
				icon={<span aria-hidden="true" className="icon-[solar--settings-linear] size-4 shrink-0" />}
				trailing={
					clawOnline ? (
						<span aria-hidden="true" className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
					) : undefined
				}
				className={cn("no-drag", !iconOnly && "w-full justify-start", className)}
				{...props}
			>
				{iconOnly ? undefined : settingsFallbackLabel}
			</GlassButton>
		);
	},
);
