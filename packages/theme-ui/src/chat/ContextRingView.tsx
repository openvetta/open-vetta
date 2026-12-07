import { Tooltip } from "@vetta-org/ui";
import type { JSX } from "react";

const SIZE = 16;
const STROKE = 3;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SPIN_ARC = CIRCUMFERENCE * 0.25;

/**
 * 空着那段（轨道）的颜色与浓度。
 *
 * 不用 --secondary：它在多数主题里与输入栏底色只差几级（深色约 1.0~1.1:1），再乘 50%
 * 铺上去等于没画，用户看不出圈里还剩多少。--muted-foreground 是各主题都保证与表面拉得
 * 开的文字级灰，取 35% 后深浅两套配色与全部内置主题都稳定落在 1.6~2.0:1——是一道看得
 * 见的槽，又压不过 --primary 画的进度弧。透明度留在属性上而不是写进 color-mix，是为了
 * 让半透明输入栏、插件浮层下面透出的东西都照常参与合成。
 */
const TRACK_STROKE = "var(--muted-foreground, #888)";
const TRACK_OPACITY = 0.35;

/** 悬停卡片的内容，文案由宿主按语言拼好。 */
export interface ContextRingHint {
	/** 小标题，例如「上下文」。 */
	readonly title: string;
	/** 右上角的大号读数，例如「22%」；用量未知时不给。 */
	readonly value?: string;
	/** 读数下面的一行，例如「234k / 1.0M tokens」或「正在压缩…」。 */
	readonly detail: string;
	/** 底部的操作提示，例如「点击查看构成」。 */
	readonly action?: string;
	/** 进度条的比例 0–100；不给就不画进度条（用量未知、压缩中）。 */
	readonly percent?: number;
	/** 接近上限：读数与进度条换成警示色。 */
	readonly critical?: boolean;
}

export interface ContextRingViewProps {
	/** Progress 0–100; ignored while compacting. */
	percent: number;
	/** Precomputed dashoffset for progress arc. */
	offset: number;
	/** Progress arc stroke color. */
	color: string;
	isCompacting: boolean;
	/** 一句话的用量说明：读屏名称；没有 `hint` 时也是悬停提示的内容。 */
	tooltip: string;
	/** 悬停卡片；给了就代替 `tooltip` 那一行字。 */
	hint?: ContextRingHint;
	/** 点卡片底部的操作提示（例如打开构成弹层）；不给时那一行只是文字。 */
	onHintAction?: () => void;
	/** 暂时不弹悬停提示（例如圈自己的弹层正开着）。 */
	tooltipDisabled?: boolean;
	className?: string;
}

/**
 * 悬停提示用通用 `Tooltip`（气泡挂到 body，不在圈内做绝对定位）。
 *
 * 输入栏所在的列带 `isolate` 与 `overflow-clip`（见 DefaultChatView 的 layout 注释），
 * 圈内绝对定位的元素既会被那圈裁掉、也压不过右邻的活动面板，靠提 z-index 救不回来；
 * 挂出文档流后两端都不成立。
 */
export function ContextRingView({
	percent: _percent,
	offset,
	color,
	isCompacting,
	tooltip,
	hint,
	onHintAction,
	tooltipDisabled = false,
	className,
}: ContextRingViewProps): JSX.Element {
	return (
		<Tooltip
			content={
				hint
					? ({ close }) => (
							<HintCard
								hint={hint}
								onAction={
									onHintAction
										? () => {
												close();
												onHintAction();
											}
										: undefined
								}
							/>
						)
					: tooltip
			}
			disabled={tooltipDisabled}
			delay={200}
			className={hint ? "max-w-none px-3.5 pt-2.5 pb-3" : "max-w-none whitespace-nowrap"}
		>
			<div className={`relative flex items-center cursor-default${className ? ` ${className}` : ""}`}>
				<svg
					width={SIZE}
					height={SIZE}
					className={isCompacting ? "" : "rotate-[-90deg]"}
					style={isCompacting ? { animation: "context-ring-spin 1s linear infinite" } : undefined}
				>
					<circle
						cx={SIZE / 2}
						cy={SIZE / 2}
						r={RADIUS}
						fill="none"
						stroke={TRACK_STROKE}
						strokeWidth={STROKE}
						opacity={TRACK_OPACITY}
					/>
					{isCompacting ? (
						<circle
							cx={SIZE / 2}
							cy={SIZE / 2}
							r={RADIUS}
							fill="none"
							stroke="#f59e0b"
							strokeWidth={STROKE}
							strokeDasharray={`${SPIN_ARC} ${CIRCUMFERENCE - SPIN_ARC}`}
							strokeLinecap="round"
						/>
					) : (
						<circle
							cx={SIZE / 2}
							cy={SIZE / 2}
							r={RADIUS}
							fill="none"
							stroke={color}
							strokeWidth={STROKE}
							strokeDasharray={CIRCUMFERENCE}
							strokeDashoffset={offset}
							strokeLinecap="round"
							style={{ transition: "stroke-dashoffset 0.4s ease, stroke 0.3s ease" }}
						/>
					)}
				</svg>
			</div>
		</Tooltip>
	);
}

/**
 * 悬停卡片：小标题配大号读数，下面一根细进度条和用量，最底下一行淡色的操作提示。
 * 读数用等宽数字，用量变化时不会左右跳。
 */
function HintCard({
	hint,
	onAction,
}: {
	readonly hint: ContextRingHint;
	readonly onAction?: () => void;
}): JSX.Element {
	const { title, value, detail, action, percent, critical } = hint;
	const fill = critical ? "bg-destructive" : "bg-primary";
	return (
		<div data-context-ring-hint="" className="w-48">
			<div className="flex items-baseline justify-between gap-3">
				<span className="text-[11px] font-medium tracking-wide text-muted-foreground">{title}</span>
				{value ? (
					<span
						className={`text-[17px] leading-6 font-semibold tabular-nums ${critical ? "text-destructive" : "text-foreground"}`}
					>
						{value}
					</span>
				) : null}
			</div>
			{percent !== undefined ? (
				<div className="mt-1.5 h-1 overflow-hidden rounded-full bg-foreground/10">
					<div
						className={`h-full rounded-full ${fill}`}
						style={{ width: `${Math.min(100, Math.max(percent > 0 ? 2 : 0, percent))}%` }}
					/>
				</div>
			) : null}
			<div className="mt-1.5 text-[11.5px] leading-4 text-foreground/80 tabular-nums">{detail}</div>
			{action ? (
				<div className="mt-2 border-t border-foreground/[0.08] pt-1.5">
					{onAction ? (
						<button
							type="button"
							onClick={onAction}
							className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center justify-between rounded-md px-1.5 py-1 text-[11px] text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.07] hover:text-foreground focus-visible:bg-foreground/[0.07]"
						>
							{action}
							<span className="icon-[solar--alt-arrow-right-linear] size-3" aria-hidden="true" />
						</button>
					) : (
						<div className="py-1 text-[11px] text-muted-foreground">{action}</div>
					)}
				</div>
			) : null}
		</div>
	);
}

export { CIRCUMFERENCE };
