import { type JSX, useEffect, useId, useState } from "react";

export interface StorageCylinderSegment {
	readonly id: string;
	readonly bytes: number;
	/** 只用主题变量拼出来的颜色。 */
	readonly color: string;
}

export interface StorageCylinderProps {
	readonly segments: readonly StorageCylinderSegment[];
	/** 整根代表的体积；比各段之和大时，右侧露出空的部分。 */
	readonly capacityBytes: number;
	readonly activeId: string | null;
	readonly onActiveChange: (id: string | null) => void;
}

const WIDTH = 616;
const RADIUS_Y = 17;
const RADIUS_X = 6;
/** 指到某段时，它右侧的各段让开这么多；超出画布的部分落在页面留白里。 */
const SPREAD = 8;
const LEFT = RADIUS_X;
const RIGHT = WIDTH - RADIUS_X;
const SEAM = 2;
const MIN_WIDTH = 4;
const TRANSITION = "transition-[d,cx,transform,opacity] duration-500 ease-out motion-reduce:transition-none";

/** 左缘向左弯、右端盖向右弯的圆柱段；从左往右画，后一段自然盖住前一段的端盖。 */
function bodyPath(x0: number, x1: number): string {
	const arc = `A ${RADIUS_X} ${RADIUS_Y} 0 0 0`;
	return `M ${x0} 0 ${arc} ${x0} ${RADIUS_Y * 2} L ${x1} ${RADIUS_Y * 2} ${arc} ${x1} 0 Z`;
}

/**
 * 横向圆柱：一段一类，拼成总占用。以扁平为主，只靠弧形接缝、端盖和很淡的明暗带一点立体感。
 * 纯示意图，信息与键盘操作都在图例里。
 * 宽度变化走 CSS 过渡：首次出现时从左侧长出来，清理后往回退，露出空的部分。
 */
export function StorageCylinder({
	segments,
	capacityBytes,
	activeId,
	onActiveChange,
}: StorageCylinderProps): JSX.Element {
	const id = useId();
	const [grown, setGrown] = useState(false);
	const pieces = capacityBytes > 0 ? segments.filter((segment) => segment.bytes > 0) : [];
	const hasPieces = pieces.length > 0;

	useEffect(() => {
		if (!hasPieces) return;
		const frame = requestAnimationFrame(() => setGrown(true));
		return () => cancelAnimationFrame(frame);
	}, [hasPieces]);

	// 先给每段留出看得见的最小宽度，剩下的再按占比分，总长不会超出。
	const usable = RIGHT - LEFT - SEAM * Math.max(0, pieces.length - 1) - MIN_WIDTH * pieces.length;
	const activeIndex = pieces.findIndex((piece) => piece.id === activeId);
	let cursor = LEFT;

	return (
		<svg
			aria-hidden="true"
			viewBox={`0 0 ${WIDTH} ${RADIUS_Y * 2}`}
			className="block w-full select-none overflow-visible"
			onMouseLeave={() => onActiveChange(null)}
		>
			<defs>
				{/* 黑白只表现材质明暗，不承担语义，深浅色下都成立。 */}
				<linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="white" stopOpacity="0.16" />
					<stop offset="0.5" stopColor="white" stopOpacity="0" />
					<stop offset="1" stopColor="black" stopOpacity="0.1" />
				</linearGradient>
			</defs>

			<path d={bodyPath(LEFT, RIGHT)} className="fill-muted-foreground/10" />

			{pieces.map((piece, index) => {
				const x0 = grown ? cursor : LEFT;
				cursor += MIN_WIDTH + (piece.bytes / capacityBytes) * usable;
				const x1 = grown ? cursor : LEFT;
				cursor += SEAM;
				const shift = activeIndex >= 0 && index > activeIndex ? SPREAD : 0;
				return (
					<g
						key={piece.id}
						className={TRANSITION}
						style={{ transform: `translateX(${shift}px)` }}
						onMouseEnter={() => onActiveChange(piece.id)}
					>
						<path d={bodyPath(x0, x1)} fill={piece.color} className={TRANSITION} />
						<path d={bodyPath(x0, x1)} fill={`url(#${id})`} className={TRANSITION} />
						<ellipse
							cx={x1}
							cy={RADIUS_Y}
							rx={RADIUS_X}
							ry={RADIUS_Y}
							fill={`color-mix(in srgb, ${piece.color} 78%, white)`}
							className={TRANSITION}
						/>
					</g>
				);
			})}
		</svg>
	);
}
