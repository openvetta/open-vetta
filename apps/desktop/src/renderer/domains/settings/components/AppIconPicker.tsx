import { Button } from "@shared/components/ui/button";
import { SegmentedControl } from "@shared/components/ui/segmented-control";
import { cn } from "@shared/lib/utils";
import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { SELECT_TRIGGER_CLASS } from "@vetta-org/ui";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useState } from "react";
import type { AppIconId } from "@/shared/app-icon";
import type { AppearanceAppIconGroup } from "./useAppearanceSettingsModel";

/** 超椭圆（n=5）轮廓，与系统应用图标的形状一致；坐标是 0–100 的百分比。 */
const SQUIRCLE_POINTS = Array.from({ length: 72 }, (_, i) => {
	const t = (i / 72) * Math.PI * 2;
	const c = Math.cos(t);
	const s = Math.sin(t);
	const x = 50 + 50 * Math.sign(c) * Math.abs(c) ** (2 / 5);
	const y = 50 + 50 * Math.sign(s) * Math.abs(s) ** (2 / 5);
	return [x.toFixed(2), y.toFixed(2)] as const;
});

/** 图片本身是满铺方形，用 clip-path 裁。 */
const SQUIRCLE_CLIP = `polygon(${SQUIRCLE_POINTS.map(([x, y]) => `${x}% ${y}%`).join(",")})`;
const SQUIRCLE_OUTLINE = SQUIRCLE_POINTS.map(([x, y]) => `${x},${y}`).join(" ");

function SquircleIcon({ className, src }: { className?: string; src: string }): JSX.Element {
	return (
		<img
			alt=""
			className={cn("pointer-events-none select-none object-cover", className)}
			draggable={false}
			src={src}
			style={{ clipPath: SQUIRCLE_CLIP }}
		/>
	);
}

/** 选中描边：沿图标轮廓外扩一圈。用 SVG 画而不是叠底色，缝隙才能透出浮层的毛玻璃底。 */
function SquircleRing(): JSX.Element {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 100 100"
			className="pointer-events-none absolute -inset-[4.5px] h-[calc(100%+9px)] w-[calc(100%+9px)] overflow-visible text-blue-500"
		>
			<polygon
				points={SQUIRCLE_OUTLINE}
				fill="none"
				stroke="currentColor"
				strokeWidth={3}
				strokeLinejoin="round"
				vectorEffect="non-scaling-stroke"
			/>
		</svg>
	);
}

/**
 * 设置项右侧显示当前图标与名字，点开是与「制作小票」同款的舞台浮层：
 * 左边立着当前图标的大图，右边分组挑选。点选立即生效，浮层留着方便接着比较。
 */
export function AppIconPicker({
	groups,
	labels,
	onSelect,
}: {
	groups: AppearanceAppIconGroup[];
	labels: { title: string; description: string; done: string };
	onSelect: (id: AppIconId) => void;
}): JSX.Element | null {
	const activeGroup = groups.find((group) => group.options.some((option) => option.active)) ?? groups[0];
	const [tabId, setTabId] = useState(activeGroup?.id);
	const current = activeGroup?.options.find((option) => option.active) ?? activeGroup?.options[0];
	if (!activeGroup || !current) return null;
	const shownGroup = groups.find((group) => group.id === tabId) ?? activeGroup;
	return (
		<DialogPrimitive.Root
			onOpenChange={(open) => {
				// 每次打开先停在当前图标所在的那组。
				if (open) setTabId(activeGroup.id);
			}}
		>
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
					<SquircleIcon src={current.preview} className="aspect-square w-[min(340px,calc(100vw-64px))]" />
				}
			>
				<DialogPrimitive.Title className="text-[20px] font-semibold text-foreground">
					{labels.title}
				</DialogPrimitive.Title>
				<DialogPrimitive.Description className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
					{labels.description}
				</DialogPrimitive.Description>

				<SegmentedControl
					className="mt-6 flex w-full [&>button]:flex-1"
					items={groups.map((group) => ({ key: group.id, label: group.label }))}
					value={shownGroup.id}
					onChange={setTabId}
				/>
				{/* 五列下每组都正好两行，切换分组时浮层高度不变。 */}
				<div className="mt-5 grid grid-cols-5 justify-items-center gap-y-4">
					{shownGroup.options.map((option) => (
						<button
							key={option.id}
							type="button"
							title={option.label}
							aria-label={option.label}
							aria-pressed={option.active}
							onClick={() => onSelect(option.id)}
							className="group relative h-9 w-9 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
						>
							<SquircleIcon
								src={option.preview}
								className={cn("h-full w-full", !option.active && "transition-transform group-hover:scale-105")}
							/>
							{option.active && <SquircleRing />}
						</button>
					))}
				</div>
				<div className="mt-4 text-center text-[12px] font-medium text-foreground">{current.label}</div>

				<DialogPrimitive.Close asChild>
					<Button variant="primary" className="mt-6 w-full">
						{labels.done}
					</Button>
				</DialogPrimitive.Close>
			</StageDialogContent>
		</DialogPrimitive.Root>
	);
}
