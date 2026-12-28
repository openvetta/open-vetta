import { cn } from "@vetta-org/ui/utils";
import { type JSX, memo } from "react";
import { SessionStatusIcon } from "../sidebar/SessionStatusIcon";
import { ConversationTagDotsView } from "./ConversationTagDotsView";
import { SessionRenameInputView } from "./SessionRenameInputView";
import { SessionRowMoreButton } from "./SessionRowMoreButton";
import { SessionTitleMarquee } from "./SessionTitleMarquee";
import { IMMEDIATE_SESSION_SELECTION_STYLE } from "./session-row-transition";
import { NO_PROJECT_ICON, PROJECT_TYPE_ICONS, REMOTE_PROJECT_ICON } from "./types";
import { prepareSidebarSelection } from "./useActiveSessionAutoScroll";

export interface StatusSessionRowViewProps {
	active: boolean;
	label: string;
	/** 会话所属的项目名；不属于任何项目时为空，改显示 `noProjectLabel`。 */
	projectLabel?: string;
	/** 所属项目在 SSH 远程主机上，图标与项目行一致。 */
	projectRemote?: boolean;
	noProjectLabel: string;
	moreLabel?: string;
	tagColors?: readonly string[];
	titleExtra?: string;
	pinned: boolean;
	renaming: boolean;
	running: boolean;
	scheduled: boolean;
	/** 跑完还没打开看。 */
	unread: boolean;
	/** 等用户回答或审批。 */
	waiting: boolean;
	contextMenuEnabled: boolean;
	/** 自动化会话组组头：本组运行次数。存在时整行点击即展开/收起，不提供更多菜单。 */
	groupCount?: number;
	groupExpanded?: boolean;
	/** 会话组展开后的组员行，缩进一级。 */
	nested?: boolean;
	onOpenContextMenu: (event: React.MouseEvent) => void;
	onRename: (name: string) => void;
	onRenameDone: () => void;
	onSelect: () => void;
}

/** 右上角的状态；同一时刻只显示最要紧的一个，空闲会话什么都不画。 */
function RowStatus({
	active,
	pinned,
	running,
	scheduled,
	unread,
	waiting,
}: Pick<
	StatusSessionRowViewProps,
	"active" | "pinned" | "running" | "scheduled" | "unread" | "waiting"
>): JSX.Element | null {
	if (waiting) return <SessionStatusIcon active={active} running={running} scheduled={scheduled} waiting />;
	if (running) {
		return (
			<svg
				aria-hidden="true"
				data-session-status="running"
				viewBox="0 0 14 14"
				className="project-running-icon size-3.5 shrink-0 animate-spin text-muted-foreground [animation-duration:2.4s] motion-reduce:animate-none"
			>
				{/* 周长约 34.6，正好 8 段虚线，首尾相接处不会出现半截。 */}
				<circle
					cx="7"
					cy="7"
					r="5.5"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.4"
					strokeDasharray="2.6 1.72"
				/>
			</svg>
		);
	}
	if (unread) {
		return (
			<span aria-hidden="true" data-session-status="unread" className="flex size-3.5 shrink-0 items-center justify-center">
				<span className="size-2 rounded-full bg-primary" />
			</span>
		);
	}
	if (scheduled) return <SessionStatusIcon active={active} running={false} scheduled />;
	if (pinned) {
		return <span aria-hidden="true" className="icon-[solar--pin-linear] size-3.5 shrink-0 text-muted-foreground/70" />;
	}
	return null;
}

/** 按状态分组时的会话行：第一行标题与状态，第二行所属项目。memo 的前提同 DefaultSessionRowView。 */
export const StatusSessionRowView = memo(function StatusSessionRowView({
	active,
	label,
	projectLabel,
	projectRemote = false,
	noProjectLabel,
	moreLabel,
	tagColors,
	titleExtra,
	pinned,
	renaming,
	running,
	scheduled,
	unread,
	waiting,
	contextMenuEnabled,
	groupCount,
	groupExpanded,
	nested = false,
	onOpenContextMenu,
	onRename,
	onRenameDone,
	onSelect,
}: StatusSessionRowViewProps): JSX.Element {
	const isGroup = groupCount !== undefined;
	const showMore = !renaming && contextMenuEnabled && !isGroup;
	return (
		<div
			data-session-row="true"
			className={cn(
				"group/session-row flex items-stretch rounded-lg",
				active ? "bg-foreground/[0.1]" : "hover:bg-foreground/[0.05]",
			)}
			style={IMMEDIATE_SESSION_SELECTION_STYLE}
		>
			<button
				type="button"
				data-session-active={active ? "true" : undefined}
				aria-expanded={isGroup ? groupExpanded === true : undefined}
				onClick={(event) => {
					if (renaming) return;
					prepareSidebarSelection(event.currentTarget);
					onSelect();
				}}
				onContextMenu={(event) => {
					event.preventDefault();
					if (contextMenuEnabled) onOpenContextMenu(event);
				}}
				className={cn(
					"flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg py-1.5 pr-2.5 text-left",
					nested ? "pl-6" : "pl-2.5",
					showMore && "group-hover/session-row:pr-0",
				)}
			>
				<span className="flex w-full min-w-0 items-center gap-2">
					{renaming ? (
						<SessionRenameInputView initialValue={label} onCancel={onRenameDone} onCommit={onRename} />
					) : (
						<>
							<SessionTitleMarquee
								className="text-[13px] font-medium text-foreground"
								label={label}
								title={titleExtra ? `${label}\n${titleExtra}` : label}
							/>
							{isGroup ? (
								<span className="flex shrink-0 items-center text-[11px] tabular-nums text-muted-foreground/60">
									{groupCount}
									<span
										aria-hidden="true"
										className={cn(
											"icon-[mdi--chevron-right] size-3.5 transition-transform",
											groupExpanded && "rotate-90",
										)}
									/>
								</span>
							) : null}
							{/* 悬停时「更多」出现在同一位置，状态先让开。 */}
							<span className={cn("flex shrink-0 empty:hidden", showMore && "group-hover/session-row:hidden")}>
								<RowStatus
									active={active}
									pinned={pinned}
									running={running}
									scheduled={scheduled}
									unread={unread}
									waiting={waiting}
								/>
							</span>
						</>
					)}
				</span>
				<span
					// 「无项目」逐行念出来只是噪音；有项目名时才并入按钮的名称。
					aria-hidden={projectLabel ? undefined : true}
					className="flex w-full min-w-0 items-center gap-1.5 text-[12px] leading-4 text-muted-foreground"
				>
					<span
						aria-hidden="true"
						className={cn(
							projectLabel ? (projectRemote ? REMOTE_PROJECT_ICON : PROJECT_TYPE_ICONS.normal) : NO_PROJECT_ICON,
							"size-3.5 shrink-0",
						)}
					/>
					<span className="truncate">{projectLabel ?? noProjectLabel}</span>
					{tagColors && tagColors.length > 0 ? <ConversationTagDotsView colors={tagColors} /> : null}
				</span>
			</button>
			{showMore ? (
				<SessionRowMoreButton className="rounded-r-lg" label={moreLabel} onOpen={onOpenContextMenu} />
			) : null}
		</div>
	);
});
