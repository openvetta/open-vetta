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

interface ActivityPanelContextValue {
	readonly displayedWidth: number;
	readonly isOpen: boolean;
	readonly isResizing: boolean;
	readonly close: () => void;
	readonly registerDesktop: (element: HTMLElement | null) => void;
	readonly registerSurface: (element: HTMLDivElement | null) => void;
	readonly resize: (delta: number) => void;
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
}: ActivityPanelRootProps): JSX.Element {
	const liveWidthRef = useRef(width);
	const locallyResizingRef = useRef(false);
	const desktopElementRef = useRef<HTMLElement | null>(null);
	const surfaceElementRef = useRef<HTMLDivElement | null>(null);
	const resizeBoundsRef = useRef({ minWidth, maxWidth });
	resizeBoundsRef.current = { minWidth, maxWidth };

	useLayoutEffect(() => {
		if (!locallyResizingRef.current) liveWidthRef.current = width;
	}, [width]);

	const registerDesktop = useCallback((element: HTMLElement | null) => {
		desktopElementRef.current = element;
	}, []);
	const registerSurface = useCallback((element: HTMLDivElement | null) => {
		surfaceElementRef.current = element;
	}, []);

	const resizeStart = useCallback((): void => {
		liveWidthRef.current = width;
		locallyResizingRef.current = true;
		surfaceElementRef.current?.style.setProperty("transition", "none");
		onResizeStart?.();
	}, [onResizeStart, width]);
	const resize = useCallback(
		(delta: number): void => {
			const bounds = resizeBoundsRef.current;
			const nextWidth = Math.min(
				bounds.maxWidth,
				Math.max(bounds.minWidth, liveWidthRef.current + delta),
			);
			if (nextWidth === liveWidthRef.current) return;
			liveWidthRef.current = nextWidth;
			const widthCss = `${nextWidth}px`;
			if (desktopElementRef.current) desktopElementRef.current.style.width = widthCss;
			if (surfaceElementRef.current) surfaceElementRef.current.style.width = widthCss;
			onResize?.(nextWidth);
		},
		[onResize],
	);
	const resizeEnd = useCallback((): void => {
		const finalWidth = liveWidthRef.current;
		locallyResizingRef.current = false;
		surfaceElementRef.current?.style.removeProperty("transition");
		onResizeEnd?.(finalWidth);
	}, [onResizeEnd]);
	const close = useCallback(() => onOpenChange(false), [onOpenChange]);

	const contextValue = useMemo<ActivityPanelContextValue>(
		() => ({
			close,
			displayedWidth: width,
			isOpen,
			isResizing,
			registerDesktop,
			registerSurface,
			resize,
			resizeEnd,
			resizeReset: onResizeReset,
			resizeStart,
		}),
		[close, isOpen, isResizing, onResizeReset, registerDesktop, registerSurface, resize, resizeEnd, resizeStart, width],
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
					"absolute inset-y-0 left-0 flex min-h-0 flex-col [contain:layout_style]",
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

export function ActivityPanelResizeHandle(): JSX.Element | null {
	const { isOpen, resize, resizeEnd, resizeReset, resizeStart } = useActivityPanelContext("ResizeHandle");
	if (!isOpen) return null;
	return (
		<ResizeHandle
			side="left"
			onResizeStart={resizeStart}
			onResize={resize}
			onResizeEnd={resizeEnd}
			onReset={resizeReset}
		/>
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
