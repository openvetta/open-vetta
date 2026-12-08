import { AnimatePresence, motion } from "motion/react";
import {
	type JSX,
	type KeyboardEvent as ReactKeyboardEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
} from "react";
import { createPortal } from "react-dom";
import { ThemeSurface } from "../appearance/ThemeSurface";
import "./command-menu.css";
import { cn, GLASS_PANEL_CLASS, OVERLAY_BACKDROP_CLASS } from "@vetta-org/ui/utils";

const TABBABLE_SELECTOR = [
	"a[href]",
	"area[href]",
	"button:not([disabled])",
	'input:not([disabled]):not([type="hidden"])',
	"select:not([disabled])",
	"textarea:not([disabled])",
	'[tabindex]:not([tabindex="-1"])',
].join(", ");

function getTabbableElements(container: HTMLElement): HTMLElement[] {
	return Array.from(container.querySelectorAll<HTMLElement>(TABBABLE_SELECTOR)).filter(
		(element) =>
			element.tabIndex >= 0 &&
			!element.closest("[hidden]") &&
			element.getAttribute("aria-hidden") !== "true",
	);
}

/**
 * 居中偏上的 Splash 面板外壳：遮罩 + 入场动效 + 高光边 + 主题 surface 槽位。
 * ⌘T 命令面板与「添加项目」这类选项面板共用这一份，样式只在这里改一次。
 *
 * 自己 portal 到 body：宿主可能把它挂在侧栏之类带 transform / contain 的祖先里，
 * 那样 `fixed` 会相对祖先定位，面板就缩在侧栏里了。
 *
 * 只管外壳：头部（搜索框 / 标题）、列表和底栏都由调用方通过插槽传入，
 * 键盘导航与关闭快捷键由宿主负责，本组件只处理点击遮罩关闭。
 * 面板顶部对齐而非垂直居中：内容条数会变，垂直居中会让头部随内容上下跳。
 */

export interface SplashPanelProps {
	readonly open: boolean;
	readonly onClose: () => void;
	/** 无障碍名称（对话框的 aria-label）。 */
	readonly label: string;
	/** 顶部区域，例如搜索框或标题；与列表之间由调用方自带分隔。 */
	readonly header?: ReactNode;
	readonly children: ReactNode;
	/** 底部提示栏。 */
	readonly footer?: ReactNode;
	/** 面板宽度（CSS 值），默认 640px 与命令面板一致。 */
	readonly width?: string;
}

export function SplashPanel({
	open,
	onClose,
	label,
	header,
	children,
	footer,
	width = "640px",
}: SplashPanelProps): JSX.Element {
	const overlayRef = useRef<HTMLDivElement | null>(null);
	const dialogRef = useRef<HTMLDivElement | null>(null);
	const wasOpenRef = useRef(false);
	const previousFocusRef = useRef<HTMLElement | null>(null);

	useLayoutEffect(() => {
		if (open && !wasOpenRef.current) {
			const active = document.activeElement;
			previousFocusRef.current =
				active instanceof HTMLElement && !dialogRef.current?.contains(active) ? active : null;
			if (dialogRef.current && !dialogRef.current.contains(active)) {
				dialogRef.current.focus({ preventScroll: true });
			}
		} else if (!open && wasOpenRef.current) {
			const previous = previousFocusRef.current;
			previousFocusRef.current = null;
			if (previous?.isConnected) {
				previous.focus({ preventScroll: true });
			}
		}
		wasOpenRef.current = open;
	}, [open]);

	useEffect(
		() => () => {
			if (wasOpenRef.current && previousFocusRef.current?.isConnected) {
				previousFocusRef.current.focus({ preventScroll: true });
			}
		},
		[],
	);

	const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		if (event.defaultPrevented || event.key !== "Tab") return;
		const dialog = dialogRef.current;
		if (!dialog) return;
		const tabbables = getTabbableElements(dialog);
		if (tabbables.length === 0) {
			event.preventDefault();
			dialog.focus({ preventScroll: true });
			return;
		}
		const first = tabbables[0];
		const last = tabbables[tabbables.length - 1];
		const active = document.activeElement;
		if (event.shiftKey) {
			if (active === first || active === dialog || !dialog.contains(active)) {
				event.preventDefault();
				last.focus();
			}
		} else if (active === last || !dialog.contains(active)) {
			event.preventDefault();
			first.focus();
		}
	};

	return createPortal(
		<AnimatePresence>
			{open && (
				<motion.div
					ref={overlayRef}
					initial={{ opacity: 0 }}
					animate={{ opacity: 1 }}
					exit={{ opacity: 0 }}
					transition={{ duration: 0.14 }}
					// 与 ConfirmDialogView 同因：portal 到 body 后需显式恢复指针事件。
					// 蒙层与其他弹出层统一（OVERLAY_BACKDROP_CLASS：压暗 + 模糊背景）。
					className={cn("pointer-events-auto fixed inset-0 z-[100] flex items-start justify-center pt-[12vh]", OVERLAY_BACKDROP_CLASS)}
					onMouseDown={(event) => {
						if (event.target === overlayRef.current) onClose();
					}}
				>
					<motion.div
						ref={dialogRef}
						role="dialog"
						aria-modal="true"
						aria-label={label}
						tabIndex={-1}
						onKeyDown={handleDialogKeyDown}
						initial={{ opacity: 0, scale: 0.96, y: -8 }}
						animate={{ opacity: 1, scale: 1, y: 0 }}
						exit={{ opacity: 0, scale: 0.96, y: -8 }}
						transition={{ duration: 0.16, ease: [0.25, 0.1, 0.25, 1] }}
						style={{ width: `min(${width}, calc(100vw - 32px))` }}
						// 玻璃面板：与 ButtonGroup 同一套半透明叠层 + 内阴影高光边（见 GLASS_PANEL_CLASS）。
						className={cn("command-menu-sheen relative flex flex-col rounded-2xl outline-none", GLASS_PANEL_CLASS)}
					>
						<ThemeSurface slot="root.commandMenu.panel" />
						<div className="relative z-10 flex min-h-0 flex-col">
							{header}
							{children}
							{footer}
						</div>
					</motion.div>
				</motion.div>
			)}
		</AnimatePresence>,
		document.body,
	);
}
