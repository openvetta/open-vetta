import { type SidebarSessionListScope, sidebarIdleSessionsOpenAtom } from "@shared/store/atoms";
import { DefaultSessionListView } from "@vetta-org/theme-ui/project/DefaultSessionListView";
import { DefaultSessionRowView } from "@vetta-org/theme-ui/project/DefaultSessionRowView";
import { SessionStatusSectionView } from "@vetta-org/theme-ui/project/SessionStatusSectionView";
import { StatusSessionRowView } from "@vetta-org/theme-ui/project/StatusSessionRowView";
import { useAtom } from "jotai";
import { memo, useCallback } from "react";
import {
	type DefaultSessionListItemView,
	useDefaultSessionListModel,
} from "../../../../hooks/useDefaultSessionListModel";
import type { SidebarConversationInfo } from "../../../../services/sidebar-conversation-projection";
import type { SidebarStatusSection } from "../../../../services/sidebar-status-sections";
import type { SidebarConversationOrigin } from "../../../../services/sidebar-flat-conversations";

/** 两行布局的行高，只用作虚拟列表的初始估计，实际高度由列表自己测。 */
const STATUS_ROW_HEIGHT = 46;

/**
 * 每行一个 memo 组件，per-row 回调在这里用 useCallback 固定住。
 * 直接在 renderSession 里现造 onSelect/onRename/onOpenContextMenu 的话，
 * 三个箭头函数每次渲染都换引用，下游 DefaultSessionRowView 的 memo 会全部落空。
 */
const DefaultSessionRow = memo(function DefaultSessionRow({
	item,
	contextMenuEnabled,
	moreLabel,
	onOpenContextMenu,
	onRename,
	onRenameDone,
	onSelect,
	onToggleGroup,
	noProjectLabel,
	status,
}: {
	item: DefaultSessionListItemView;
	contextMenuEnabled: boolean;
	moreLabel: string;
	onOpenContextMenu: (event: React.MouseEvent, session: SidebarConversationInfo) => void;
	onRename: (session: SidebarConversationInfo, name: string) => void;
	onRenameDone: () => void;
	onSelect: (session: SidebarConversationInfo) => void;
	onToggleGroup: (taskId: string) => void;
	noProjectLabel: string;
	/** 所在的状态分段；缺省表示不按状态分组，用单行布局。 */
	status?: SidebarStatusSection;
}): JSX.Element {
	const { session, groupTaskId } = item;
	const handleContextMenu = useCallback(
		(event: React.MouseEvent) => onOpenContextMenu(event, session),
		[onOpenContextMenu, session],
	);
	const handleRename = useCallback((name: string) => onRename(session, name), [onRename, session]);
	// 自动化会话组组头：点击展开/收起历次运行，不直接打开某一次。
	const handleSelect = useCallback(
		() => (groupTaskId ? onToggleGroup(groupTaskId) : onSelect(session)),
		[groupTaskId, onSelect, onToggleGroup, session],
	);

	if (status) {
		return (
			<StatusSessionRowView
				active={item.active}
				contextMenuEnabled={contextMenuEnabled && !groupTaskId}
				groupCount={item.groupCount}
				groupExpanded={item.groupExpanded}
				nested={item.nested}
				label={item.label}
				moreLabel={moreLabel}
				noProjectLabel={noProjectLabel}
				projectLabel={item.projectLabel}
				projectRemote={item.projectRemote}
				pinned={item.pinned}
				renaming={item.renaming}
				running={item.running}
				scheduled={item.scheduled}
				tagColors={item.tagColors}
				titleExtra={item.titleExtra}
				unread={status === "unread"}
				waiting={item.waiting}
				onOpenContextMenu={handleContextMenu}
				onRename={handleRename}
				onRenameDone={onRenameDone}
				onSelect={handleSelect}
			/>
		);
	}

	return (
		<DefaultSessionRowView
			active={item.active}
			contextMenuEnabled={contextMenuEnabled && !groupTaskId}
			groupCount={item.groupCount}
			groupExpanded={item.groupExpanded}
			nested={item.nested}
			iconClassName={item.iconClassName}
			label={item.label}
			moreLabel={moreLabel}
			pinned={item.pinned}
			renaming={item.renaming}
			running={item.running}
			waiting={item.waiting}
			scheduled={item.scheduled}
			tagColors={item.tagColors}
			titleExtra={item.titleExtra}
			onOpenContextMenu={handleContextMenu}
			onRename={handleRename}
			onRenameDone={onRenameDone}
			onSelect={handleSelect}
		/>
	);
});

interface DefaultSessionListProps {
	activeSessionPath: string;
	className?: string;
	cwd: string;
	filter: SidebarSessionListScope;
	loading: boolean;
	onNewSession?: () => void;
	onRenameSession: (cwd: string, sessionPath: string, name: string) => void;
	onSelectSession: (cwd: string, session: SidebarConversationInfo) => void;
	projectOrigins?: ReadonlyMap<string, SidebarConversationOrigin>;
	scrollParent: HTMLElement | null;
	onSectionContextMenu?: (event: React.MouseEvent) => void;
	sessions: SidebarConversationInfo[];
}

export const DefaultSessionList = memo(function DefaultSessionList(
	props: DefaultSessionListProps,
): JSX.Element {
	const model = useDefaultSessionListModel(props);
	const [idleOpen, setIdleOpen] = useAtom(sidebarIdleSessionsOpenAtom);
	const changeIdleOpen = (open: boolean): void => {
		// 收起时顺带退回默认条数，重新展开不会又是一长串。
		if (!open) model.actions.collapseToDefault();
		setIdleOpen(open);
	};
	const listProps = {
		labels: model.labels,
		loading: props.loading,
		onEmptyAction: model.actions.emptyAction,
		onToggleShowAll: model.actions.toggleShowAll,
		scrollParent: props.scrollParent,
	};
	const renderRow = (item: DefaultSessionListItemView, status?: SidebarStatusSection): JSX.Element => (
			<DefaultSessionRow
				key={item.key}
				item={item}
				contextMenuEnabled={model.contextMenuEnabled}
				moreLabel={model.labels.more}
				onOpenContextMenu={model.actions.openContextMenu}
				onRename={model.actions.rename}
				onRenameDone={model.actions.renameDone}
				onSelect={model.actions.select}
				onToggleGroup={model.actions.toggleGroup}
				noProjectLabel={model.labels.noProject}
				status={status}
			/>
	);

	if (model.statusSections && !props.loading) {
		return (
			<div className={props.className}>
				{model.statusSections.map((section) => {
					// 「需要你」「进行中」「未读」始终全部露出；「展开更多」和折叠都只属于「空闲」。
					const idle = section.id === "idle";
					return (
						<SessionStatusSectionView
							key={section.id}
							label={section.label}
							count={section.count}
							onHeaderContextMenu={props.onSectionContextMenu}
							disclosure={idle ? { open: idleOpen, onOpenChange: changeIdleOpen } : undefined}
						>
							<DefaultSessionListView
								{...listProps}
								renderSession={(item: DefaultSessionListItemView) => renderRow(item, section.id)}
								rowHeight={STATUS_ROW_HEIGHT}
								hasMore={idle && model.hasMore}
								sessions={section.sessions}
								showAll={idle && model.showAll}
								totalCount={section.count}
								visibleSessions={section.visibleSessions}
							/>
						</SessionStatusSectionView>
					);
				})}
				{props.filter !== "conversation" && model.totalCount === 0 && idleOpen ? (
					<p className="px-2.5 pb-2 text-[12px] text-muted-foreground">{model.labels.emptyTitle}</p>
				) : null}
			</div>
		);
	}

	return (
		<DefaultSessionListView
			{...listProps}
			renderSession={(item: DefaultSessionListItemView) => renderRow(item)}
			className={props.className}
			hasMore={model.hasMore}
			sessions={model.sessions}
			showAll={model.showAll}
			totalCount={model.totalCount}
			visibleSessions={model.visibleSessions}
		/>
	);
});
