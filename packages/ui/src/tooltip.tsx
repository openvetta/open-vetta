import * as React from "react";
import { HoverCard as HoverCardPrimitive } from "radix-ui";
import type { ButtonGroupShape, ButtonGroupVariant } from "./button-group";
import { cn } from "./utils";

/**
 * 通用悬停提示：圆角矩形加一个居中的小尖尖，指向触发器。外观参数与 `ButtonGroup` 同一套（`shape` / `variant` / `blur`），
 * 放在按钮组旁边时两者是一个家族。
 *
 * 用法：`<Tooltip content="优化提示词"><button … /></Tooltip>`；`children` 是触发器，可以是另一个 Radix 触发器（`asChild` 合并事件）。
 * 提示里放可点的入口时传 `interactive`，`content` 写成函数拿到 `close`，点完入口收起提示。
 *
 * 位置：默认从上方弹出，上方放不下时自动翻到下方（`side` 可改首选方向）。尖尖跟着翻转，始终指向触发器中心；
 * 提示被窗口边缘推开时尖尖也仍指向触发器。
 *
 * 外观（`variant`）：
 * - `glass`（默认）：半透明底叠在内容上，可选背景模糊；深色加上沿亮线，深浅色都有一层柔和投影。
 * - `flat`：实色底，不加投影、高光和模糊；深色补一圈极淡描边，免得和页面背景糊在一起。
 * - `ghost`：不画底也不画尖尖，只有内容，适合贴在已知纯色背景上的轻量标注。
 * 模糊只对 `glass` 生效，由 `blur` 开启（默认开）。`shape` 默认是 `square`（圆角矩形），`pill` 是胶囊。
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
	extends Omit<React.ComponentProps<typeof HoverCardPrimitive.Content>, "content" | "children" | "asChild"> {
	/** 提示内容；函数形式能拿到 `close`。为空（`null` / `undefined` / `false` / `""`）时只渲染触发器。 */
	content: React.ReactNode | ((api: TooltipApi) => React.ReactNode);
	/** 触发器：单个可接收 ref 与事件的元素。 */
	children: React.ReactElement;
	/** 外观：`square` 圆角矩形（默认）或 `pill` 胶囊。 */
	shape?: TooltipShape;
	/** 外观：`glass` 玻璃（默认）、`flat` 扁平、`ghost` 幽灵（无底）。 */
	variant?: TooltipVariant;
	/** 是否给提示加背景模糊，默认开，只对 `glass` 生效。 */
	blur?: boolean;
	/** 提示里有可点的入口：收起留出一点延迟，让指针能移进来。 */
	interactive?: boolean;
	/** 悬停多久后弹出，毫秒，默认 400。 */
	delay?: number;
	/** 不弹出提示，只渲染触发器。 */
	disabled?: boolean;
}

const ARROW_WIDTH = 12;
const ARROW_HEIGHT = 6;
/** 尖尖朝下（`side="top"` 的方向）的三角，尖端略圆；其他方向由 Radix 旋转。用 clip-path 而不是 SVG，背景模糊才能裁成三角。 */
const ARROW_STYLE: React.CSSProperties = {
	width: ARROW_WIDTH,
	height: ARROW_HEIGHT,
	clipPath: "path('M0 0H12L7.15 5.1Q6 6.2 4.85 5.1Z')",
};

/** 底色：正文和尖尖共用，两者看起来才是一整块。 */
function fillClass(variant: TooltipVariant, blur: boolean): string {
	if (variant === "ghost") return "";
	if (variant === "flat") return "bg-popover";
	return cn(
		"bg-white/70 dark:bg-[color-mix(in_srgb,var(--popover)_70%,transparent)]",
		blur && "backdrop-blur-xl backdrop-saturate-150",
	);
}

/** 外缘：只加在正文上。 */
function edgeClass(variant: TooltipVariant): string {
	if (variant === "ghost") return "";
	if (variant === "flat") return "dark:ring-1 dark:ring-white/10";
	return cn(
		"shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_6px_16px_-6px_rgb(0_0_0/0.22)]",
		"dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_8px_24px_rgb(0_0_0/0.35)]",
	);
}

function Tooltip({
	content,
	children,
	shape = "square",
	variant = "glass",
	blur = true,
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
	const pointer = React.useRef({ over: false, pressed: false });
	const empty = content === null || content === undefined || content === false || content === "";
	if (disabled || empty) return children;
	const fill = fillClass(variant, blur);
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
					data-slot="tooltip"
					data-variant={variant}
					data-shape={shape}
					side={side}
					sideOffset={sideOffset}
					collisionPadding={collisionPadding}
					className={cn(
						"no-drag z-50 flex max-w-64 origin-(--radix-hover-card-content-transform-origin) items-center gap-1.5 px-2.5 py-1.5 text-[12px] leading-4 text-popover-foreground outline-hidden",
						shape === "pill" ? "rounded-full" : "rounded-xl",
						fill,
						edgeClass(variant),
						"duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95",
						"data-[side=top]:slide-in-from-bottom-1 data-[side=bottom]:slide-in-from-top-1 data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1",
						!pressed && "data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
						className,
					)}
					{...props}
				>
					{typeof content === "function" ? content({ close: () => setOpen(false) }) : content}
					{variant === "ghost" ? null : (
						<HoverCardPrimitive.Arrow asChild width={ARROW_WIDTH} height={ARROW_HEIGHT}>
							<div data-slot="tooltip-arrow" className={fill} style={ARROW_STYLE} />
						</HoverCardPrimitive.Arrow>
					)}
				</HoverCardPrimitive.Content>
			</HoverCardPrimitive.Portal>
		</HoverCardPrimitive.Root>
	);
}

export { Tooltip };
