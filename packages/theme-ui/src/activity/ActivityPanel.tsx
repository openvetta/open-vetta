import { cn, OVERLAY_BACKDROP_CLASS } from "@vetta-org/ui/utils";
import { AnimatePresence, motion } from "motion/react";
import {
	createContext,
	forwardRef,
	type ComponentPropsWithoutRef,
	type JSX,
	type ReactNode,
	type Ref,
	useCallback,
	useContext,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import { ResizeHandle } from "../layout/ResizeHandle";
import { edgePullProgress, edgePullStretch, moveEdgePull, startEdgePull } from "./edge-pull";

interface ActivityPanelContextValue {
	readonly displayedWidth: number;
	readonly isOpen: boolean;
	readonly isResizing: boolean;
	readonly close: () => void;
	readonly registerDesktop: (element: HTMLElement | null) => void;
	readonly registerSurface: (element: HTMLDivElement | null) => void;
	readonly registerPullHint: (element: HTMLDivElement | null) => void;
	readonly resize: (delta: number) => void | false;
	readonly resizeEnd: () => void;
	readonly resizeStart: () => void;
	readonly resizeReset?: () => void;
}

const ActivityPanelContext = createContext<ActivityPanelContextValue | null>(null);

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
	if (typeof ref === "function") ref(value);
	else if (ref) (ref as { current: T | null }).current = value;
}

export interface ActivityPanelRootProps {
	readonly children: ReactNode;
	readonly isOpen: boolean;
	readonly isResizing?: boolean;
	readonly width: number;
	readonly minWidth: number;
	readonly maxWidth: number;
	readonly onOpenChange: (open: boolean) => void;
	readonly onResizeStart?: () => void;
	/** Reports the absolute live width while the local shell follows the pointer. */
	readonly onResize?: (width: number) => void;
	readonly onResizeEnd?: (width: number) => void;
	/** 双击分隔条：宿主把宽度恢复成默认值。 */
	readonly onResizeReset?: () => void;
	/**
	 * 拖到最宽并停顿之后继续往外拉时触发，拖拽随即结束：这次不再报 `onResizeEnd`，宽度回到拖之前。
	 * 不传则只是停在最大宽度。提示内容由 `ActivityPanel.ResizeHandle` 的 `pullHint` 给出。
	 */
	readonly onPullPastMax?: () => void;
}

/** Owns controlled panel state and resize behavior. Layout remains explicit children. */
export function ActivityPanelRoot({
	children,
	isOpen,
	isResizing = false,
	width,
	minWidth,
	maxWidth,
	onOpenChange,
	onResizeStart,
	onResize,
	onResizeEnd,
	onResizeReset,
	onPullPastMax,
}: ActivityPanelRootProps): JSX.Element {
	const dragRef = useRef(startEdgePull(width));
	const locallyResizingRef = useRef(false);
	const desktopElementRef = useRef<HTMLElement | null>(null);
	const surfaceElementRef = useRef<HTMLDivElement | null>(null);
	const pullHintElementRef = useRef<HTMLDivElement | null>(null);
	const resizeBoundsRef = useRef({ minWidth, maxWidth, enabled: false });
	resizeBoundsRef.current = { minWidth, maxWidth, enabled: onPullPastMax !== undefined };

	useLayoutEffect(() => {
		if (!locallyResizingRef.current) dragRef.current = startEdgePull(width);
	}, [width]);

	const registerDesktop = useCallback((element: HTMLElement | null) => {
		desktopElementRef.current = element;
	}, []);
	const registerSurface = useCallback((element: HTMLDivElement | null) => {
		surfaceElementRef.current = element;
	}, []);

	const registerPullHint = useCallback((element: HTMLDivElement | null) => {
		pullHintElementRef.current = element;
	}, []);
	/** 多拉的部分只让面板往会话上伸一点，会话列本身不动。 */
	const showPull = useCallback((stretch: number, progress: number): void => {
		const surface = surfaceElementRef.current;
		if (surface) {
			surface.style.left = `${-stretch}px`;
			surface.style.width = `${dragRef.current.width + stretch}px`;
		}
		const hint = pullHintElementRef.current;
		if (hint) {
			hint.dataset.visible = String(progress > 0);
			hint.style.setProperty("--pull-progress", String(progress));
		}
	}, []);

	const resizeStart = useCallback((): void => {
		dragRef.current = startEdgePull(width);
		locallyResizingRef.current = true;
		surfaceElementRef.current?.style.setProperty("transition", "none");
		onResizeStart?.();
	}, [onResizeStart, width]);
	const resize = useCallback(
		(delta: number): void | false => {
			const previous = dragRef.current;
			const next = moveEdgePull(previous, delta, resizeBoundsRef.current, performance.now());
			dragRef.current = next;
			if (next.width !== previous.width) {
				const widthCss = `${next.width}px`;
				if (desktopElementRef.current) desktopElementRef.current.style.width = widthCss;
				if (surfaceElementRef.current) surfaceElementRef.current.style.width = widthCss;
				onResize?.(next.width);
			}
			if (next.pull !== previous.pull) showPull(edgePullStretch(next), edgePullProgress(next));
			if (edgePullProgress(next) >= 1) return false;
		},
		[onResize, showPull],
	);
	const resizeEnd = useCallback((): void => {
		const { width: finalWidth, pull } = dragRef.current;
		const committed = edgePullProgress(dragRef.current) >= 1;
		const surface = surfaceElementRef.current;
		if (committed) {
			// 先通知，宿主还能量到面板此刻的位置；之后手动还原宽度，React 的 width 没变，不会替我们写回去。
			onPullPastMax?.();
			dragRef.current = startEdgePull(width);
			if (desktopElementRef.current) desktopElementRef.current.style.width = `${width}px`;
		}
		if (pull > 0) {
			const stretch = edgePullStretch({ ...dragRef.current, pull });
			showPull(0, 0);
			if (!committed && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
				surface?.animate?.(
					[
						{ left: `${-stretch}px`, width: `${finalWidth + stretch}px` },
						{ left: "0px", width: `${finalWidth}px` },
					],
					{ duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
				);
			}
		}
		locallyResizingRef.current = false;
		surface?.style.removeProperty("transition");
		if (!committed) onResizeEnd?.(finalWidth);
	}, [onPullPastMax, onResizeEnd, showPull, width]);
	const close = useCallback(() => onOpenChange(false), [onOpenChange]);

	const contextValue = useMemo<ActivityPanelContextValue>(
		() => ({
			close,
			displayedWidth: width,
			isOpen,
			isResizing,
			registerDesktop,
			registerPullHint,
			registerSurface,
			resize,
			resizeEnd,
			resizeReset: onResizeReset,
			resizeStart,
		}),
		[close, isOpen, isResizing, onResizeReset, registerDesktop, registerPullHint, registerSurface, resize, resizeEnd, resizeStart, width],
	);

	return (
		<ActivityPanelContext.Provider value={contextValue}>
			{children}
		</ActivityPanelContext.Provider>
	);
}

export interface ActivityPanelDesktopProps extends ComponentPropsWithoutRef<"aside"> {
	/** The host decides whether desktop layout applies at the current breakpoint. */
	readonly present?: boolean;
}

/** Desktop layout boundary. The width snaps to its target so siblings reflow only once. */
export const ActivityPanelDesktop = forwardRef<HTMLElement, ActivityPanelDesktopProps>(
	function ActivityPanelDesktop(
		{ present = true, className, children, style, ...props },
		forwardedRef,
	) {
		const { displayedWidth, isOpen, registerDesktop } = useActivityPanelContext("Desktop");
		const setRef = useCallback(
			(element: HTMLElement | null) => {
				registerDesktop(element);
				assignRef(forwardedRef, element);
			},
			[forwardedRef, registerDesktop],
		);
		if (!present) return null;
		return (
			<aside
				ref={setRef}
				className={cn(
					"relative flex h-full min-h-0 shrink-0 flex-col overflow-visible",
					className,
				)}
				style={{
					...style,
					width: isOpen ? displayedWidth : 0,
				}}
				{...props}
			>
				{children}
			</aside>
		);
	},
);

export interface ActivityPanelSurfaceProps extends ComponentPropsWithoutRef<"div"> {}

/** Visual surface that slides independently of the desktop layout boundary. */
export const ActivityPanelSurface = forwardRef<HTMLDivElement, ActivityPanelSurfaceProps>(
	function ActivityPanelSurface({ className, children, style, ...props }, forwardedRef) {
		const { displayedWidth, isOpen, isResizing, registerSurface } = useActivityPanelContext("Surface");
		const setRef = useCallback(
			(element: HTMLDivElement | null) => {
				registerSurface(element);
				assignRef(forwardedRef, element);
			},
			[forwardedRef, registerSurface],
		);
		return (
			<div
				ref={setRef}
				aria-hidden={!isOpen}
				inert={!isOpen}
				className={cn(
					"absolute inset-y-0 left-0 flex min-h-0 flex-col",
					isResizing
						? "transition-none"
						: "transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,0.61,0.36,1)] motion-reduce:transition-none",
					isOpen ? "opacity-100" : "pointer-events-none opacity-0",
					className,
				)}
				style={{ ...style, width: displayedWidth, transform: isOpen ? "none" : "translateX(100%)" }}
				{...props}
			>
				{children}
			</div>
		);
	},
);

export interface ActivityPanelHeaderProps extends ComponentPropsWithoutRef<"div"> {}

export const ActivityPanelHeader = forwardRef<HTMLDivElement, ActivityPanelHeaderProps>(
	function ActivityPanelHeader({ className, ...props }, forwardedRef) {
		return (
			<div
				ref={forwardedRef}
				className={cn(
					"group/activity-tabs relative z-20 flex shrink-0 items-end pt-3",
					className,
				)}
				{...props}
			/>
		);
	},
);

export interface ActivityPanelBodyProps extends ComponentPropsWithoutRef<"div"> {}

export const ActivityPanelBody = forwardRef<HTMLDivElement, ActivityPanelBodyProps>(
	function ActivityPanelBody({ className, ...props }, forwardedRef) {
		return (
			<div
				ref={forwardedRef}
				className={cn("flex min-h-0 flex-1 flex-col", className)}
				{...props}
			/>
		);
	},
);

export interface ActivityPanelResizeHandleProps {
	/** 拖到最宽后浮在面板左缘外侧的一句提示，说明继续拉会怎样；配合 Root 的 `onPullPastMax`。 */
	readonly pullHint?: string;
}

export function ActivityPanelResizeHandle({ pullHint }: ActivityPanelResizeHandleProps): JSX.Element | null {
	const { isOpen, registerPullHint, resize, resizeEnd, resizeReset, resizeStart } = useActivityPanelContext("ResizeHandle");
	if (!isOpen) return null;
	return (
		<>
			<ResizeHandle
				side="left"
				onResizeStart={resizeStart}
				onResize={resize}
				onResizeEnd={resizeEnd}
				onReset={resizeReset}
			/>
			{pullHint ? (
				<div
					ref={registerPullHint}
					aria-hidden
					data-visible="false"
					className="pointer-events-none absolute right-full top-1/2 z-30 mr-3 flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg bg-popover px-2.5 py-1.5 text-[12px] text-popover-foreground opacity-0 shadow-md transition-opacity duration-150 data-[visible=true]:opacity-[calc(0.6+0.4*var(--pull-progress))]"
				>
					<span className="icon-[solar--alt-arrow-left-linear] h-3.5 w-3.5 [transform:translateX(calc(var(--pull-progress,0)*-4px))]" />
					{pullHint}
				</div>
			) : null}
		</>
	);
}

export interface ActivityPanelSheetProps extends ComponentPropsWithoutRef<typeof motion.div> {
	/** The host decides whether sheet layout applies at the current breakpoint. */
	readonly present?: boolean;
	readonly backdropClassName?: string;
}

/** Responsive sheet recipe with an explicit child tree and shared Root close behavior. */
export function ActivityPanelSheet({
	present = true,
	backdropClassName,
	className,
	children,
	...props
}: ActivityPanelSheetProps): JSX.Element {
	const { close, isOpen } = useActivityPanelContext("Sheet");
	return (
		<AnimatePresence>
			{present && isOpen ? (
				<>
					<motion.div
						key="activity-sheet-backdrop"
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 0.2 }}
						onClick={close}
						className={cn("fixed inset-0 z-40", OVERLAY_BACKDROP_CLASS, backdropClassName)}
					/>
					<motion.div
						key="activity-sheet"
						initial={{ y: "100%" }}
						animate={{ y: 0 }}
						exit={{ y: "100%" }}
						transition={{ duration: 0.26, ease: [0.22, 0.61, 0.36, 1] }}
						className={cn(
							"fixed inset-x-0 bottom-0 top-16 z-50 flex flex-col rounded-t-2xl border-t border-border bg-background p-2 shadow-2xl shadow-black/40",
							className,
						)}
						{...props}
					>
						{children}
					</motion.div>
				</>
			) : null}
		</AnimatePresence>
	);
}

function useActivityPanelContext(part: string): ActivityPanelContextValue {
	const context = useContext(ActivityPanelContext);
	if (!context) throw new Error(`ActivityPanel.${part} must be used within ActivityPanel.Root`);
	return context;
}

/** Compound primitives for composing host-specific activity workspaces. */
export const ActivityPanel = {
	Root: ActivityPanelRoot,
	Desktop: ActivityPanelDesktop,
	Surface: ActivityPanelSurface,
	Header: ActivityPanelHeader,
	Body: ActivityPanelBody,
	ResizeHandle: ActivityPanelResizeHandle,
	Sheet: ActivityPanelSheet,
} as const;
