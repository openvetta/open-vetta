import { type PluginToolCallSlotProps, useActiveConversation, useTranslation } from "@vetta-org/plugin-sdk";
import { DesignIcon, openCanvasFor } from "../header/canvas-header-action";
import { createdDesignOf } from "./created-design";

const THUMB = 40;

/** 按设计的真实比例画一个小画框，一眼分得出手机、桌面还是长页。 */
function FrameThumb({ size, live }: { size: { width: number; height: number } | null; live: boolean }): JSX.Element {
	const scale = size ? THUMB / Math.max(size.width, size.height) : 0;
	return (
		<span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
			{size ? (
				<span
					className={`rounded-[4px] border-[1.5px] border-current bg-primary/15 ${live ? "animate-pulse" : ""}`}
					style={{ width: Math.max(8, size.width * scale), height: Math.max(8, size.height * scale) }}
				/>
			) : (
				<DesignIcon className="size-6" />
			)}
		</span>
	);
}

/**
 * `vetd_create` 在对话里的样子：设计名、类型与尺寸、要做的界面，外加打开画布的入口。
 *
 * 结果里的其余内容（发牌候选、下一步说明）是写给模型看的，不展示；真要用户挑方向时
 * 模型会另外提问。收在折叠的过程里，展开那一行才显示。取不到项目目录时
 * 没有画布可开，不给按钮。
 */
export function CreatedDesignCard({ toolCall }: PluginToolCallSlotProps): JSX.Element {
	const { t } = useTranslation();
	const { cwd } = useActiveConversation();
	const design = createdDesignOf(toolCall);
	const { state, size, vetdPath } = design;

	const status = t(`toolCall.create.${state}`);
	// 建好是默认情况，有名字时不必再说一遍；其余状态与类型、尺寸排在同一行。
	const facts = [
		design.name && state !== "created" ? status : null,
		design.product ? t(`toolCall.create.product.${design.product}`) : null,
		size ? `${size.width} × ${size.height}` : null,
	].filter((fact) => fact !== null);

	return (
		// 面板很窄时按钮换到下一行，不和文字抢位置。
		<div className="my-1 flex min-w-0 max-w-full flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-2xl bg-[color-mix(in_srgb,var(--foreground)_5%,var(--background))] p-3">
			<div className="flex min-w-0 flex-1 basis-60 items-center gap-3.5">
				<FrameThumb size={size} live={state === "creating"} />
				<div className="min-w-0 flex-1 space-y-0.5">
					<div className="truncate text-[13px] font-medium text-foreground" title={vetdPath ?? undefined}>
						{design.name ?? status}
					</div>
					{facts.length > 0 ? (
						<div
							className={`truncate text-[12px] tabular-nums ${state === "failed" ? "text-destructive" : "text-muted-foreground"}`}
						>
							{facts.join(" · ")}
						</div>
					) : null}
					{design.error ? (
						<div className="line-clamp-2 break-words text-[12px] text-muted-foreground" title={design.error}>
							{design.error}
						</div>
					) : design.screens.length > 0 ? (
						<div className="truncate text-[12px] text-muted-foreground/70" title={design.screens.join(" · ")}>
							{design.screens.join(" · ")}
						</div>
					) : null}
				</div>
			</div>
			{state === "created" && vetdPath && cwd ? (
				<button
					type="button"
					onClick={() => openCanvasFor(cwd, vetdPath)}
					className="ml-auto shrink-0 whitespace-nowrap rounded-full bg-foreground/[0.07] px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:bg-foreground/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					{t("header.openCanvas")}
				</button>
			) : null}
		</div>
	);
}
