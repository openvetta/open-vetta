import { cn } from "@shared/lib/utils";
import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { SELECT_TRIGGER_CLASS } from "@vetta-org/ui";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useState } from "react";
import type { AppIconId } from "@/shared/app-icon";
import { AppIconHoneycomb } from "./AppIconHoneycomb";
import { SquircleIcon } from "./SquircleIcon";
import type { AppearanceAppIconOption } from "./useAppearanceSettingsModel";

/** 设置项右侧显示当前图标与名字，点开是舞台浮层，里面只有一块可拖动的图标表盘，点哪枚换哪枚。 */
export function AppIconPicker({
	options,
	labels,
	onSelect,
}: {
	options: AppearanceAppIconOption[];
	labels: { title: string; description: string; close: string };
	onSelect: (id: AppIconId) => void;
}): JSX.Element | null {
	const [open, setOpen] = useState(false);
	const current = options.find((option) => option.active) ?? options[0];
	if (!current) return null;
	return (
		<DialogPrimitive.Root open={open} onOpenChange={setOpen}>
			<DialogPrimitive.Trigger asChild>
				<button
					type="button"
					className={cn(
						"group flex h-10 items-center gap-2 rounded-lg px-2 text-[12px] font-medium outline-none transition-colors",
						SELECT_TRIGGER_CLASS,
					)}
				>
					<SquircleIcon src={current.preview} className="h-6 w-6 shrink-0" />
					<span className="min-w-0 flex-1 truncate text-left text-foreground">{current.label}</span>
					<span className="icon-[mdi--chevron-right] ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
				</button>
			</DialogPrimitive.Trigger>
			<StageDialogContent
				onOpenAutoFocus={(event) => event.preventDefault()}
				artwork={
					<>
						<DialogPrimitive.Title className="sr-only">{labels.title}</DialogPrimitive.Title>
						<DialogPrimitive.Description className="sr-only">{labels.description}</DialogPrimitive.Description>
						<AppIconHoneycomb options={options} onSelect={onSelect} onDismiss={() => setOpen(false)} />
						{/* 离顶 48px：避开 Windows 右上角的窗口控制按钮。 */}
						<DialogPrimitive.Close asChild>
							<button
								type="button"
								title={labels.close}
								aria-label={labels.close}
								className="fixed top-12 right-6 flex h-9 w-9 items-center justify-center rounded-full bg-white text-black shadow-md outline-none transition-transform hover:scale-105 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
							>
								<span aria-hidden className="icon-[mdi--close] h-5 w-5" />
							</button>
						</DialogPrimitive.Close>
					</>
				}
			/>
		</DialogPrimitive.Root>
	);
}
