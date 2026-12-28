import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ThemeSurface } from "../appearance/ThemeSurface";
import "./command-menu.css";
import { cn, GLASS_PANEL_CLASS, OVERLAY_BACKDROP_CLASS } from "@vetta-org/ui/utils";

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

/** 关闭后最迟多久清掉面板，略长于退场动画。 */
const EXIT_DEADLINE_MS = 400;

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
	const containerRef = useRef<HTMLDivElement | null>(null);
	const overlayRef = useRef<HTMLDivElement | null>(null);

	// 进场动画还没起步就关闭时，motion 不会报告退场结束，透明的全屏遮罩会一直挡住窗口。
	// 到点换掉 key 整个重建；正常退场时里面早已清空，这一步没有可见变化。
	const [generation, setGeneration] = useState(0);
	const wasOpenRef = useRef(open);
	useEffect(() => {
		const closing = wasOpenRef.current && !open;
		wasOpenRef.current = open;
		if (!closing) return;
		const timer = setTimeout(() => setGeneration((value) => value + 1), EXIT_DEADLINE_MS);
		return () => clearTimeout(timer);
	}, [open]);

	return createPortal(
		<AnimatePresence key={generation}>
			{open && (
				<motion.div
					ref={containerRef}
					initial={{ opacity: 0 }}
					animate={{ opacity: 1 }}
					exit={{ opacity: 0 }}
					transition={{ duration: 0.14 }}
					// 与 ConfirmDialogView 同因：portal 到 body 后需显式恢复指针事件。
					// no-drag：窗口顶部是 -webkit-app-region: drag，系统会抢走那里的鼠标事件，
					// 蒙层盖在上面也点不掉——只有把这一层标成 no-drag，空白处点击才归页面。
					// 遮罩与面板保持兄弟关系：避免 backdrop-filter 嵌套触发 Chromium/macOS 合成闪烁。
					className="no-drag pointer-events-auto fixed inset-0 z-[100] flex items-start justify-center pt-[12vh]"
					onMouseDown={(event) => {
						if (event.target === containerRef.current || event.target === overlayRef.current) onClose();
					}}
				>
					<div
						ref={overlayRef}
						data-slot="splash-overlay"
						className={cn("absolute inset-0 isolate", OVERLAY_BACKDROP_CLASS)}
					/>
					<motion.div
						role="dialog"
						data-slot="splash-panel"
						aria-modal="true"
						aria-label={label}
						initial={{ scale: 0.96, y: -8 }}
						animate={{ scale: 1, y: 0 }}
						exit={{ scale: 0.96, y: -8 }}
						transition={{ duration: 0.16, ease: [0.25, 0.1, 0.25, 1] }}
						style={{ width: `min(${width}, calc(100vw - 32px))` }}
						// 玻璃面板：与 ButtonGroup 同一套半透明叠层 + 内阴影高光边（见 GLASS_PANEL_CLASS）。
						// Windows / Linux 上由应用样式按 data-slot 改成实色面板（见 apps/desktop 的 styles.css）。
						className={cn("command-menu-sheen relative z-10 flex flex-col rounded-2xl", GLASS_PANEL_CLASS)}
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
