import { useTranslation } from "@vetta-org/plugin-sdk";
import { memo } from "react";
import { DEFAULT_FRAME_RADIUS } from "../vetd/manifest-types";
import type { FrameActivity } from "./design-runtime";
import { FrameActivityOverlay } from "./FrameActivityOverlay";
import type { PlannedFrame } from "./planned-frames";

interface PlannedFramesProps {
	frames: readonly PlannedFrame[];
	activity: ReadonlyMap<string, FrameActivity>;
	size: { readonly width: number; readonly height: number };
	/** 第一块的左上角；其余依次向右，与新 frame 自动落位的规则一致。 */
	origin: { readonly x: number; readonly y: number };
	gap: number;
}

const LABEL_SCALE = "var(--vetd-lscale, 1)";

/** 还没画出来的页面：标题 + 空底，不可选中、不挡操作。写到它时用与真 frame 相同的「创作中」浮层。 */
export const PlannedFrames = memo(function PlannedFrames({ frames, activity, size, origin, gap }: PlannedFramesProps) {
	const { t } = useTranslation();
	return frames.map((frame, index) => {
		const kind = activity.get(frame.id);
		const working = kind === "creating" || kind === "modifying";
		return (
			<div
				key={frame.id}
				data-vetd-planned-frame={frame.id}
				className="pointer-events-none absolute"
				style={{
					left: origin.x + index * (size.width + gap),
					top: origin.y,
					width: size.width,
					height: size.height,
					contain: "layout style",
				}}
			>
				<div
					className="absolute left-0 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs"
					style={{
						bottom: "100%",
						transform: `scale(${LABEL_SCALE}) translateY(-4px)`,
						transformOrigin: "left bottom",
						maxWidth: `calc(${size.width}px / ${LABEL_SCALE})`,
					}}
				>
					<span className="min-w-0 truncate font-medium text-muted-foreground">{frame.title}</span>
					{working ? (
						<span className="flex shrink-0 items-center gap-1 rounded-full bg-fuchsia-500/15 px-1.5 py-0.5 text-fuchsia-600">
							<span className="size-1.5 animate-pulse rounded-full bg-fuchsia-500" />
							{t("canvas.frame.creating")}
						</span>
					) : (
						<span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-muted-foreground">
							{t("canvas.frame.planned")}
						</span>
					)}
				</div>
				<div
					className="relative h-full w-full overflow-hidden bg-muted"
					style={{ borderRadius: DEFAULT_FRAME_RADIUS }}
				>
					<FrameActivityOverlay
						activity={working ? "creating" : undefined}
						frameWidth={size.width}
						frameHeight={size.height}
					/>
				</div>
			</div>
		);
	});
});
