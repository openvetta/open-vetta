import { AnimatePresence, motion } from "motion/react";
import type { JSX, ReactNode } from "react";
import { useThemeComponent } from "@vetta-org/theme-sdk";
import type { PageHeaderContentProps as SdkPageHeaderContentProps } from "@vetta-org/theme-sdk/app-shell";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { Tooltip } from "@vetta-org/ui/tooltip";
import { cn } from "@vetta-org/ui/utils";
import { PageHeaderSidebarTrigger } from "./PageHeaderSidebarTrigger";
import { PageHeaderTitle } from "./PageHeaderTitle";
import { PageHeaderWindowActions } from "./PageHeaderWindowActions";
import { HeaderCrowdingProvider, useHeaderCrowding } from "./header-crowding";
import { PageHeaderTrailingProvider } from "./page-header-trailing";

export interface PageHeaderContentProps extends SdkPageHeaderContentProps {
	/** Host-provided window chrome (connected WindowControls). */
	windowControls?: ReactNode;
}

export function PageHeaderContent({
	actions,
	classNames,
	model,
	narrow,
	windowControls,
}: PageHeaderContentProps): JSX.Element {
	const crowding = useHeaderCrowding();
	const ThemeSidebarTrigger = useThemeComponent("app.pageHeaderSidebarTrigger", PageHeaderSidebarTrigger);
	const ThemePageHeaderTitle = useThemeComponent("app.pageHeaderTitle", PageHeaderTitle);
	const ThemePageHeaderWindowActions = useThemeComponent(
		"app.pageHeaderWindowActions",
		PageHeaderWindowActions,
	);

	return (
		<>
			<div ref={crowding.leftRef} className={cn("no-drag flex min-w-0 items-center gap-2", classNames?.left)}>
				<AnimatePresence initial={false}>
					{model.triggerVisible && model.leftActions ? (
						// 触发器与动作合成一个按钮组（会话页：展开侧边栏 + 新会话）。
						<motion.div
							key="expand-group"
							initial={{ opacity: 0, scale: 0.9 }}
							animate={{ opacity: 1, scale: 1 }}
							exit={{ opacity: 0, scale: 0.9 }}
							transition={{ duration: 0.2, ease: [0.22, 0.61, 0.36, 1] }}
							// 左簇被宿主压成 gap-1，按钮组与标题之间再让出 8px。
							className="mr-2 shrink-0"
						>
							<ButtonGroup blur={false} data-chrome-group="true">
								<ButtonGroupItem
									title={model.sidebarTriggerTitle}
									aria-label={model.sidebarTriggerTitle}
									onClick={narrow ? actions.onOverlayOpen : actions.onExpandSidebar}
									onMouseEnter={narrow ? actions.onOverlayOpen : undefined}
									onMouseLeave={narrow ? actions.onOverlayClose : undefined}
									icon={<span className="icon-[solar--sidebar-minimalistic-linear] h-4 w-4" />}
								/>
								{model.leftActions}
							</ButtonGroup>
						</motion.div>
					) : model.triggerVisible ? (
						<motion.div
							key="expand"
							initial={{ opacity: 0, scale: 0.85, width: 0 }}
							animate={{ opacity: 1, scale: 1, width: 28 }}
							exit={{ opacity: 0, scale: 0.85, width: 0 }}
							transition={{ duration: 0.2, ease: [0.22, 0.61, 0.36, 1] }}
							className="shrink-0 overflow-hidden"
						>
							<ThemeSidebarTrigger
								title={model.sidebarTriggerTitle}
								onClick={narrow ? actions.onOverlayOpen : actions.onExpandSidebar}
								onMouseEnter={narrow ? actions.onOverlayOpen : undefined}
								onMouseLeave={narrow ? actions.onOverlayClose : undefined}
								className={classNames?.sidebarTrigger}
							/>
						</motion.div>
					)
					: null}
				</AnimatePresence>
				<HeaderCrowdingProvider crowded={crowding.leftCrowded}>{model.leftSlot}</HeaderCrowdingProvider>
				{!model.titleHidden && (
					<ThemePageHeaderTitle
						title={model.title}
						// 左侧有返回/搜索按钮时，标题与按钮组之间留出一点呼吸，别贴着。
						className={cn(model.leftSlot ? "ms-1.5" : undefined, classNames?.title)}
					/>
				)}
				{!model.titleHidden && model.titleInfo && (
					<Tooltip content={model.titleInfo}>
						<button
							type="button"
							aria-label={typeof model.titleInfo === "string" ? model.titleInfo : undefined}
							className="group no-drag flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground/40 outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
						>
							<span
								aria-hidden="true"
								className="icon-[solar--info-circle-linear] size-3.5 group-hover:hidden"
							/>
							<span
								aria-hidden="true"
								className="icon-[solar--info-circle-bold] hidden size-3.5 group-hover:block"
							/>
						</button>
					</Tooltip>
				)}
				{typeof model.titleBadge === "string" ? (
					<span
						className="max-w-[min(40vw,22rem)] truncate text-[11px] font-normal text-muted-foreground/55"
						title={model.titleBadge}
					>
						{model.titleBadge}
					</span>
				) : (
					model.titleBadge
				)}
			</div>
			{/* 右侧是标签条时由它让出宽度，左侧的侧边栏按钮不能被压没。 */}
			<div
				ref={crowding.rightRef}
				className="flex shrink-0 has-[[data-header-shrink]]:min-w-0 has-[[data-header-shrink]]:shrink-[999]"
			>
				<PageHeaderTrailingProvider trailing={windowControls}>
					{(trailing) => (
						<ThemePageHeaderWindowActions className={classNames?.actions} trailing={trailing}>
							<HeaderCrowdingProvider crowded={crowding.crowded}>{model.rightSlot}</HeaderCrowdingProvider>
						</ThemePageHeaderWindowActions>
					)}
				</PageHeaderTrailingProvider>
			</div>
		</>
	);
}
