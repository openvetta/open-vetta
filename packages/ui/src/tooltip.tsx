import * as React from "react";
import { HoverCard as HoverCardPrimitive } from "radix-ui";
import type { ButtonGroupShape, ButtonGroupVariant } from "./button-group";
import { TOOLTIP_ARROW_HEIGHT, type TooltipOutline, type TooltipSide, tooltipOutline } from "./tooltip-outline";
import { cn } from "./utils";

/**
 * 通用悬停提示：圆角矩形加一个居中的小尖角，指向触发器。外观参数与 `ButtonGroup` 同一套（`shape` / `variant` / `blur`），
 * 放在按钮组旁边时两者是一个家族。
 *
 * 用法：`<Tooltip content="优化提示词"><button … /></Tooltip>`；`children` 是触发器，可以是另一个 Radix 触发器（`asChild` 合并事件）。
 * 提示里放可点的入口时传 `interactive`，`content` 写成函数拿到 `close`，点完入口收起提示。
 *
 * 位置：默认从上方弹出，上方放不下时自动翻到下方（`side` 可改首选方向），尖角跟着翻到另一条边。
 * `sideOffset` 是触发器到尖端的距离。
 *
 * 外观（`variant`）：
 * - `glass`（默认）：与 `ButtonGroup` 同一套玻璃——半透明底、一层只落在形状外面的投影；
 *   深色再加按钮组那组内阴影（上沿亮线、下沿淡线、内辉光）。
 * - `flat`：实色底，不加投影、高光和模糊。
 * - `ghost`：不画底也不画尖角，只有内容，适合贴在已知纯色背景上的轻量标注。
 * 浅色下 `glass` / `flat` 都有一圈极淡的细边：白底气泡压在浅色页面上，只靠投影分不出边界。
 * 背景模糊只对 `glass` 生效，由 `blur` 开启，默认关：提示出现得频繁、面积又小，模糊的合成开销不划算；
 * 关掉时底色更实，保证文字压在内容上仍然清楚。`shape` 默认是 `square`（圆角矩形），`pill` 是胶囊。
 *
 * 正文和尖角是同一条路径（见 `tooltip-outline`）：分成两块画的话，尖角拿不到背景模糊（父元素的 backdrop-filter
 * 把它关在里面），还会被正文的投影压暗，看起来像缺了一块。同理，淡入淡出只加在各图层上，不加在外壳上：
 * 外壳透明度一变，里面的背景模糊在动画期间就失效，提示会先清晰再突然变糊。
 *
 * 交互：
 * - 按下触发器立刻收起（不播淡出），并在指针离开触发器前不再弹出：点按钮是要打开别的东西，提示这时冒出来只会闪一下。
 *   Radix 的延时打开计时器不随受控 `open` 取消，所以打开请求要在这里再过一道。
 * - 不随键盘焦点弹出：舞台、对话框关闭时焦点会还给触发器，那时弹出同样是闪一下。
 * - `interactive` 时收起稍有延迟，指针能从触发器移进提示里点里面的入口；否则指针一离开触发器就收。
 */

export type TooltipShape = ButtonGroupShape;
export type TooltipVariant = ButtonGroupVariant;

export interface TooltipApi {
	/** 收起提示，例如点了提示里的入口之后。 */
	close: () => void;
}

export interface TooltipProps
	extends Omit<React.ComponentProps<typeof HoverCardPrimitive.Content>, "content" | "children" | "asChild" | "ref"> {
	/** 提示内容；函数形式能拿到 `close`。为空（`null` / `undefined` / `false` / `""`）时只渲染触发器。 */
	content: React.ReactNode | ((api: TooltipApi) => React.ReactNode);
	/** 触发器：单个可接收 ref 与事件的元素。 */
	children: React.ReactElement;
	/** 外观：`square` 圆角矩形（默认）或 `pill` 胶囊。 */
	shape?: TooltipShape;
	/** 外观：`glass` 玻璃（默认）、`flat` 扁平、`ghost` 幽灵（无底）。 */
	variant?: TooltipVariant;
	/** 是否给提示加背景模糊，默认关（省一层 GPU 合成），只对 `glass` 生效；开了底色更透。 */
	blur?: boolean;
	/** 提示里有可点的入口：收起留出一点延迟，让指针能移进来。 */
	interactive?: boolean;
	/** 悬停多久后弹出，毫秒，默认 400。 */
	delay?: number;
	/** 不弹出提示，只渲染触发器。 */
	disabled?: boolean;
}

const SQUARE_RADIUS = 14;
const FADE = "group-data-open:animate-in group-data-open:fade-in-0 duration-100";
/**
 * 淡出停在终点：Radix 只给外壳补 `animation-fill-mode: forwards`，里面各层的淡出一结束就弹回不透明，
 * 一直亮到外壳动画结束卸载，几层结束时刻又不一样，关闭时会闪好几下。
 */
const FADE_OUT = "group-data-closed:animate-out group-data-closed:fade-out-0 group-data-closed:fill-mode-forwards";

/** 量出正文尺寸与 Radix 实际放置的方向（翻转后会变），算出外形。 */
function useOutline(host: HTMLElement | null, radius: (height: number) => number): TooltipOutline | null {
	const [box, setBox] = React.useState<{ width: number; height: number; side: TooltipSide } | null>(null);
	React.useLayoutEffect(() => {
		if (!host) return;
		const measure = () => {
			const side = (host.dataset.side as TooltipSide | undefined) ?? "top";
			const width = host.offsetWidth;
			const height = host.offsetHeight;
			setBox((prev) =>
				prev && prev.width === width && prev.height === height && prev.side === side ? prev : { width, height, side },
			);
		};
		measure();
		const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
		resize?.observe(host);
		const flip = new MutationObserver(measure);
		flip.observe(host, { attributes: true, attributeFilter: ["data-side"] });
		return () => {
			resize?.disconnect();
			flip.disconnect();
		};
	}, [host]);
	if (!box) return null;
	return tooltipOutline(box, radius(box.height), box.side);
}

/** 画在内容下面的几层：投影、底（含背景模糊）、边缘。都按同一条路径裁出，不接收指针。 */
function TooltipBackdrop({
	host,
	shape,
	variant,
	blur,
	fadeOut,
}: {
	host: HTMLElement | null;
	shape: TooltipShape;
	variant: Exclude<TooltipVariant, "ghost">;
	blur: boolean;
	fadeOut: boolean;
}) {
	const id = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
	const outline = useOutline(host, (height) => (shape === "pill" ? height / 2 : SQUARE_RADIUS));
	if (!outline) return null;
	const { left, top, width, height, path } = outline;
	const layer = cn("pointer-events-none absolute", FADE, fadeOut && FADE_OUT);
	const box: React.CSSProperties = { left, top, width, height };
	const glass = variant === "glass";
	return (
		<>
			{glass ? (
				// 投影只留在形状外面：玻璃是半透明的，投影落在里面会把它压脏，尖角也会被压得看不见。
				<svg aria-hidden data-slot="tooltip-shadow" className={layer} style={box} overflow="visible">
					<filter id={`${id}-shadow`} x="-100%" y="-100%" width="300%" height="300%">
						<feGaussianBlur in="SourceAlpha" stdDeviation="10" />
						<feOffset dy="6" />
						<feComposite in2="SourceAlpha" operator="out" />
					</filter>
					<path d={path} className="fill-black/[0.14] dark:fill-black/40" filter={`url(#${id}-shadow)`} />
				</svg>
			) : null}
			<span
				aria-hidden
				data-slot="tooltip-surface"
				className={cn(
					layer,
					glass
						? blur
							? "bg-white/45 backdrop-blur-sm backdrop-saturate-150 dark:bg-[color-mix(in_srgb,var(--popover)_30%,transparent)]"
							: "bg-white/[0.88] dark:bg-[color-mix(in_srgb,var(--popover)_82%,transparent)]"
						: "bg-popover",
				)}
				style={{ ...box, clipPath: `path('${path}')` }}
			/>
			{glass ? (
				// 与 ButtonGroup 深色玻璃同一组内阴影（上沿亮线、下沿淡线、一圈内辉光），但从整条轮廓算出来：
				// box-shadow 只能沿矩形走，尖角上没有，轮廓就在尖角根部断开。浅色和按钮组一样不加。
				<svg aria-hidden data-slot="tooltip-sheen" className={cn(layer, "hidden dark:block")} style={box}>
					<filter id={`${id}-sheen`} x="0" y="0" width="100%" height="100%">
						<feOffset in="SourceAlpha" dy="1" result="down" />
						<feComposite in="SourceAlpha" in2="down" operator="out" result="topEdge" />
						<feOffset in="SourceAlpha" dy="-1" result="up" />
						<feComposite in="SourceAlpha" in2="up" operator="out" result="bottomEdge" />
						<feGaussianBlur in="SourceAlpha" stdDeviation="6" result="soft" />
						<feComposite in="SourceAlpha" in2="soft" operator="arithmetic" k2="1" k3="-1" result="rim" />
						<feFlood floodColor="#fff" floodOpacity="0.12" />
						<feComposite in2="topEdge" operator="in" result="top" />
						<feFlood floodColor="#fff" floodOpacity="0.05" />
						<feComposite in2="bottomEdge" operator="in" result="bottom" />
						<feFlood floodColor="#fff" floodOpacity="0.03" />
						<feComposite in2="rim" operator="in" result="glow" />
						<feMerge>
							<feMergeNode in="glow" />
							<feMergeNode in="bottom" />
							<feMergeNode in="top" />
						</feMerge>
					</filter>
					<path d={path} filter={`url(#${id}-sheen)`} />
				</svg>
			) : null}
			{/* 浅色的细边：线宽 2、裁在形状里，只留里面那 1px，尖角上也有。深色靠内阴影，不加。 */}
			<svg aria-hidden data-slot="tooltip-hairline" className={cn(layer, "dark:hidden")} style={box}>
				<clipPath id={`${id}-inside`}>
					<path d={path} />
				</clipPath>
				<path
					d={path}
					fill="none"
					strokeWidth={2}
					clipPath={`url(#${id}-inside)`}
					className="stroke-black/[0.08]"
				/>
			</svg>
		</>
	);
}

function Tooltip({
	content,
	children,
	shape = "square",
	variant = "glass",
	blur = false,
	interactive = false,
	delay = 400,
	disabled = false,
	side = "top",
	sideOffset = 6,
	collisionPadding = 8,
	className,
	...props
}: TooltipProps) {
	const [open, setOpen] = React.useState(false);
	const [pressed, setPressed] = React.useState(false);
	const [host, setHost] = React.useState<HTMLDivElement | null>(null);
	const pointer = React.useRef({ over: false, pressed: false });
	const empty = content === null || content === undefined || content === false || content === "";
	if (disabled || empty) return children;
	const drawn = variant !== "ghost";
	return (
		<HoverCardPrimitive.Root
			open={open}
			onOpenChange={(next) => {
				if (next && (!pointer.current.over || pointer.current.pressed)) return;
				setOpen(next);
			}}
			openDelay={delay}
			closeDelay={interactive ? 150 : 0}
		>
			<HoverCardPrimitive.Trigger
				asChild
				onPointerEnter={() => {
					pointer.current.over = true;
				}}
				onPointerLeave={() => {
					pointer.current = { over: false, pressed: false };
					setPressed(false);
				}}
				onPointerDown={() => {
					pointer.current.pressed = true;
					setPressed(true);
					setOpen(false);
				}}
			>
				{children}
			</HoverCardPrimitive.Trigger>
			<HoverCardPrimitive.Portal>
				<HoverCardPrimitive.Content
					ref={setHost}
					data-slot="tooltip"
					data-variant={variant}
					data-shape={shape}
					side={side}
					// Radix 量的是到正文的距离，尖角的高度要加进去。
					sideOffset={drawn ? sideOffset + TOOLTIP_ARROW_HEIGHT : sideOffset}
					collisionPadding={collisionPadding}
					className={cn(
						"group no-drag relative z-50 flex max-w-64 origin-(--radix-hover-card-content-transform-origin) px-2.5 py-1.5 text-[12px] leading-4 text-popover-foreground outline-hidden",
						// 外壳只缩放不淡入，理由见文件头。
						"duration-100 data-open:animate-in data-open:zoom-in-95",
						!pressed && "data-closed:animate-out data-closed:zoom-out-95",
						className,
					)}
					{...props}
				>
					{drawn ? <TooltipBackdrop host={host} shape={shape} variant={variant} blur={blur} fadeOut={!pressed} /> : null}
					<div className={cn("relative flex min-w-0 items-center gap-1.5", FADE, !pressed && FADE_OUT)}>
						{typeof content === "function" ? content({ close: () => setOpen(false) }) : content}
					</div>
				</HoverCardPrimitive.Content>
			</HoverCardPrimitive.Portal>
		</HoverCardPrimitive.Root>
	);
}

export { Tooltip };
