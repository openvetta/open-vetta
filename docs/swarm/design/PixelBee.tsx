// Swarm 蜜蜂像素组件参考实现。像素数据原样取自设计稿 queen-bee-svg.vetd 的
// PixelQueenBee / PixelWorkerBee；新增：翅膀拆成两帧（上扬 A、压平 B）、深色主题外描边、状态角标。
// 动画全部在 pixel-bee.css 里用 steps() 实现，只在帧切换时重绘。
import type { CSSProperties } from "react";

type PixelSpan = readonly [x: number, y: number, w: number, h: number];
type Layer = "base" | "wingLight" | "wingMid" | "light" | "highlight" | "shade" | "deep" | "ink" | "white";
type Sprite = Readonly<Record<Layer, readonly PixelSpan[]>>;

export type BeeKind = "queen" | "worker";
/** 用户可见状态，与 docs/swarm/ui.md「状态」一节一一对应。 */
export type BeeState = "working" | "waiting" | "idle" | "queued" | "blocked" | "retired" | "paused";

const SPRITES: Readonly<Record<BeeKind, Sprite>> = {
	queen: {
		base: [[3, 3, 1, 1], [7, 3, 1, 1], [13, 3, 2, 1], [3, 4, 5, 1], [12, 4, 3, 1], [3, 5, 5, 1], [11, 5, 4, 1], [3, 7, 4, 1], [9, 7, 2, 1], [13, 7, 2, 1], [5, 8, 2, 1], [9, 8, 2, 1], [13, 8, 2, 1], [5, 9, 2, 1], [9, 9, 2, 1], [13, 9, 2, 1], [3, 10, 4, 1], [9, 10, 2, 1], [13, 10, 2, 1], [3, 11, 4, 1], [9, 11, 2, 1], [13, 11, 2, 1], [3, 12, 4, 1], [9, 12, 2, 1], [13, 12, 2, 1]],
		wingLight: [[13, 3, 2, 1], [12, 4, 1, 1], [14, 4, 1, 1], [11, 5, 2, 1], [14, 5, 1, 1]],
		wingMid: [[13, 4, 1, 1], [13, 5, 1, 1]],
		light: [[5, 4, 1, 1], [3, 7, 1, 1], [9, 7, 1, 1], [13, 7, 1, 1]],
		highlight: [[3, 3, 1, 1], [7, 3, 1, 1], [4, 4, 1, 1], [6, 4, 1, 1], [5, 5, 1, 1], [4, 7, 2, 1], [10, 7, 1, 1], [14, 7, 1, 1], [9, 8, 1, 1], [13, 8, 1, 1]],
		shade: [[3, 5, 1, 1], [7, 5, 1, 1], [3, 11, 4, 1], [9, 11, 2, 1], [13, 11, 2, 1]],
		deep: [[3, 12, 4, 1], [9, 12, 2, 1], [13, 12, 2, 1]],
		ink: [[3, 2, 1, 1], [5, 2, 1, 1], [7, 2, 1, 1], [11, 2, 4, 1], [2, 3, 1, 1], [4, 3, 1, 1], [6, 3, 1, 1], [8, 3, 1, 1], [10, 3, 1, 1], [15, 3, 1, 1], [2, 4, 1, 1], [8, 4, 1, 1], [10, 4, 1, 1], [15, 4, 1, 1], [2, 5, 1, 1], [8, 5, 1, 1], [10, 5, 1, 1], [15, 5, 1, 1], [2, 6, 14, 1], [0, 7, 3, 1], [7, 7, 2, 1], [11, 7, 2, 1], [15, 7, 1, 1], [2, 8, 1, 1], [4, 8, 1, 1], [7, 8, 2, 1], [11, 8, 2, 1], [15, 8, 1, 1], [2, 9, 3, 1], [7, 9, 2, 1], [11, 9, 2, 1], [15, 9, 1, 1], [2, 10, 1, 1], [7, 10, 2, 1], [11, 10, 2, 1], [15, 10, 2, 1], [2, 11, 1, 1], [7, 11, 2, 1], [11, 11, 2, 1], [15, 11, 1, 1], [2, 12, 1, 1], [7, 12, 2, 1], [11, 12, 2, 1], [15, 12, 1, 1], [2, 13, 14, 1], [5, 14, 1, 1], [9, 14, 1, 1], [13, 14, 1, 1], [6, 15, 1, 1], [10, 15, 1, 1], [14, 15, 1, 1]],
		white: [[5, 3, 1, 1], [11, 3, 2, 1], [11, 4, 1, 1], [3, 8, 1, 1]],
	},
	worker: {
		base: [[11, 4, 2, 1], [10, 5, 3, 1], [9, 6, 4, 1], [5, 8, 4, 1], [11, 8, 2, 1], [7, 9, 2, 1], [11, 9, 2, 1], [7, 10, 2, 1], [11, 10, 2, 1], [5, 11, 4, 1], [11, 11, 2, 1], [5, 12, 4, 1], [11, 12, 2, 1]],
		wingLight: [[11, 4, 2, 1], [10, 5, 1, 1], [12, 5, 1, 1], [9, 6, 2, 1], [12, 6, 1, 1]],
		wingMid: [[11, 5, 1, 1], [11, 6, 1, 1]],
		light: [[5, 8, 1, 1], [11, 8, 1, 1]],
		highlight: [[6, 8, 2, 1], [12, 8, 1, 1], [11, 9, 1, 1]],
		shade: [[5, 11, 4, 1], [11, 11, 2, 1]],
		deep: [[5, 12, 4, 1], [11, 12, 2, 1]],
		ink: [[9, 3, 4, 1], [8, 4, 1, 1], [13, 4, 1, 1], [8, 5, 1, 1], [13, 5, 1, 1], [8, 6, 1, 1], [13, 6, 1, 1], [4, 7, 11, 1], [2, 8, 3, 1], [9, 8, 2, 1], [13, 8, 2, 1], [4, 9, 1, 1], [6, 9, 1, 1], [9, 9, 2, 1], [13, 9, 2, 1], [4, 10, 3, 1], [9, 10, 2, 1], [13, 10, 3, 1], [4, 11, 1, 1], [9, 11, 2, 1], [13, 11, 2, 1], [4, 12, 1, 1], [9, 12, 2, 1], [13, 12, 2, 1], [4, 13, 11, 1], [7, 14, 1, 1], [11, 14, 1, 1], [8, 15, 1, 1], [12, 15, 1, 1]],
		white: [[9, 4, 2, 1], [9, 5, 1, 1], [5, 9, 1, 1]],
	},
};

/** 翅膀所在区域：这部分在 A 帧显示，B 帧换成 WING_DOWN。 */
const IS_WING: Readonly<Record<BeeKind, (span: PixelSpan) => boolean>> = {
	queen: ([x, y]) => x >= 10 && y <= 5,
	worker: ([x, y]) => x >= 8 && y <= 6,
};

/** B 帧：翅膀压平贴在背上。 */
const WING_DOWN: Readonly<Record<BeeKind, Partial<Sprite>>> = {
	queen: { base: [[11, 5, 5, 1]], wingLight: [[12, 5, 4, 1]], ink: [[11, 4, 5, 1], [10, 5, 1, 1], [16, 5, 1, 1]], white: [[11, 5, 1, 1]] },
	worker: { base: [[9, 6, 5, 1]], wingLight: [[10, 6, 4, 1]], ink: [[9, 5, 5, 1], [8, 6, 1, 1], [14, 6, 1, 1]], white: [[9, 6, 1, 1]] },
};

const PAINT: readonly (readonly [Layer, string, number])[] = [
	["base", "var(--bee-color, currentColor)", 1],
	["wingLight", "#FFFFFF", 0.82],
	["wingMid", "#FFFFFF", 0.58],
	["light", "#FFFFFF", 0.65],
	["highlight", "#FFFFFF", 0.38],
	["shade", "#000000", 0.26],
	["deep", "#000000", 0.46],
	["ink", "#1B1720", 1],
	["white", "#FFFFFF", 1],
];

const RETIRED_COLOR = "#8A8F98";

function rects(spans: readonly PixelSpan[], prefix: string) {
	return spans.map(([x, y, width, height], idx) => (
		<rect key={`${prefix}-${idx}`} x={x} y={y} width={width} height={height} />
	));
}

function paint(sprite: Partial<Sprite>, pick: (span: PixelSpan) => boolean, prefix: string) {
	return PAINT.map(([layer, fill, opacity]) => {
		const spans = (sprite[layer] ?? []).filter(pick);
		if (spans.length === 0) return null;
		return (
			<g key={`${prefix}-${layer}`} fill={fill} fillOpacity={opacity}>
				{rects(spans, `${prefix}-${layer}`)}
			</g>
		);
	});
}

/** 外描边：所有与蜂相邻（8 邻域）但不属于蜂的像素。深色主题靠它把黑色描边和深色底分开。 */
function rim(spans: readonly PixelSpan[]): PixelSpan[] {
	const on = new Set<string>();
	for (const [x, y, w, h] of spans) for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) on.add(`${x + i},${y + j}`);
	const out: PixelSpan[] = [];
	for (let y = -1; y <= 18; y++)
		for (let x = -1; x <= 18; x++) {
			if (on.has(`${x},${y}`)) continue;
			let touches = false;
			for (let dx = -1; dx <= 1 && !touches; dx++)
				for (let dy = -1; dy <= 1 && !touches; dy++) touches = on.has(`${x + dx},${y + dy}`);
			if (touches) out.push([x, y, 1, 1]);
		}
	return out;
}

const allSpans = (sprite: Partial<Sprite>) => Object.values(sprite).flat() as PixelSpan[];

// 像素数据是常量，几何只算一次。
const GEOMETRY = Object.fromEntries(
	(["queen", "worker"] as const).map((kind) => {
		const sprite = SPRITES[kind];
		const isWing = IS_WING[kind];
		const body = allSpans(sprite).filter((s) => !isWing(s));
		return [
			kind,
			{
				rimUp: rim([...body, ...allSpans(sprite).filter(isWing)]),
				rimDown: rim([...body, ...allSpans(WING_DOWN[kind])]),
			},
		];
	}),
) as Record<BeeKind, { rimUp: PixelSpan[]; rimDown: PixelSpan[] }>;

/** 5×5 状态角标。waiting 有两帧，CSS 交替显示。 */
const GLYPHS = {
	waitA: ["#####", ".###.", "..#..", ".#.#.", "#####"],
	waitB: ["#####", ".#.#.", "..#..", ".###.", "#####"],
	blocked: ["..#..", "..#..", "..#..", ".....", "..#.."],
	idle: ["####.", "..#..", ".#...", "####.", "....."],
	paused: [".....", "##.##", "##.##", "##.##", "....."],
} as const;

function glyph(rows: readonly string[], key: string) {
	const spans: PixelSpan[] = [];
	rows.forEach((row, y) => [...row].forEach((c, x) => c === "#" && spans.push([x, y, 1, 1])));
	return <g key={key}>{rects(spans, key)}</g>;
}

function Badge({ state }: { state: BeeState }) {
	if (state === "waiting")
		return (
			<svg className="pixel-bee__badge pixel-bee__badge--waiting" viewBox="-1 -1 7 7" shapeRendering="crispEdges" aria-hidden>
				<rect className="pixel-bee__badge-bg" x={-1} y={-1} width={7} height={7} />
				<g className="pixel-bee__frame-a">{glyph(GLYPHS.waitA, "a")}</g>
				<g className="pixel-bee__frame-b">{glyph(GLYPHS.waitB, "b")}</g>
			</svg>
		);
	if (state === "blocked" || state === "idle" || state === "paused")
		return (
			<svg className={`pixel-bee__badge pixel-bee__badge--${state}`} viewBox="-1 -1 7 7" shapeRendering="crispEdges" aria-hidden>
				{state !== "idle" && <rect className="pixel-bee__badge-bg" x={-1} y={-1} width={7} height={7} />}
				{glyph(GLYPHS[state], state)}
			</svg>
		);
	return null;
}

export interface PixelBeeProps {
	kind: BeeKind;
	/** 任意 CSS 颜色。retired 时忽略，统一画灰。 */
	color: string;
	state?: BeeState;
	size?: number;
	/** 无障碍名称，如「@api，等待中」。不传则视为装饰。 */
	label?: string;
	className?: string;
	style?: CSSProperties;
}

export function PixelBee({ kind, color, state = "idle", size = 28, label, className, style }: PixelBeeProps) {
	const sprite = SPRITES[kind];
	const isWing = IS_WING[kind];
	const { rimUp, rimDown } = GEOMETRY[kind];
	const beeColor = state === "retired" ? RETIRED_COLOR : color;
	return (
		<span
			className={["pixel-bee", `pixel-bee--${kind}`, `pixel-bee--${state}`, className].filter(Boolean).join(" ")}
			style={{ "--bee-color": beeColor, "--bee-unit": `${size / 20}px`, width: size, height: size, ...style } as CSSProperties}
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
		>
			<svg className="pixel-bee__sprite" viewBox="-1 -1 20 20" shapeRendering="crispEdges">
				<g className="pixel-bee__wing-up">
					<g className="pixel-bee__rim">{rects(rimUp, "ru")}</g>
					{paint(sprite, isWing, "wu")}
				</g>
				<g className="pixel-bee__wing-down">
					<g className="pixel-bee__rim">{rects(rimDown, "rd")}</g>
					{paint(WING_DOWN[kind], () => true, "wd")}
				</g>
				{paint(sprite, (s) => !isWing(s), "body")}
			</svg>
			<Badge state={state} />
		</span>
	);
}
