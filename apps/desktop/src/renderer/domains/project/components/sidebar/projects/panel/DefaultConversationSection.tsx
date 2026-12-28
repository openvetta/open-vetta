import type { DefaultConversationFilter, Project } from "@shared/store/atoms";
import { cn } from "@shared/lib/utils";
import { DefaultConversationSectionView } from "@vetta-org/theme-ui/project/DefaultConversationSectionView";
import { StatusConversationSectionView } from "@vetta-org/theme-ui/project/StatusConversationSectionView";
import { sidebarConversationsOpenAtom } from "@shared/store/sidebar-sections";
import { useAtom } from "jotai";
import { useDefaultConversationSectionModel } from "../../../../hooks/useDefaultConversationSectionModel";
import { DefaultSessionList } from "./DefaultSessionList";
import type { SidebarConversationInfo } from "../../../../services/sidebar-conversation-projection";
import type { SidebarConversationOrigin } from "../../../../services/sidebar-flat-conversations";

interface DefaultConversationSectionProps {
	activeSessionPath: string;
	className?: string;
	/** 符合当前筛选的会话数。 */
	count: number;
	defaultConversationFilter: DefaultConversationFilter;
	listClassName?: string;
	onNewSession: (cwd: string) => void;
	onRenameSession: (cwd: string, sessionPath: string, name: string) => void;
	onSelectSession: (cwd: string, session: SidebarConversationInfo) => void;
	/** 按状态分组：不要「对话」标题行，「更多」并到第一段状态标题上。 */
	groupByStatus?: boolean;
	project: Project;
	/** 合并展示时混入的项目会话来源；按项目分组时缺省。 */
	projectOrigins?: ReadonlyMap<string, SidebarConversationOrigin>;
	scrollParent: HTMLElement | null;
	sessions: SidebarConversationInfo[];
	sessionsLoading: boolean;
}

export function DefaultConversationSection(
	props: DefaultConversationSectionProps,
): JSX.Element {
	const model = useDefaultConversationSectionModel({
		project: props.project,
		onNewSession: props.onNewSession,
	});
	const [open, setOpen] = useAtom(sidebarConversationsOpenAtom);
	const isEmpty = !props.sessionsLoading && props.sessions.length === 0;
	const list = (
		<DefaultSessionList
			activeSessionPath={props.activeSessionPath}
			className={cn("project-list-containment px-1.5", props.groupByStatus && "-mx-1.5", props.listClassName)}
			cwd={props.project.cwd}
			filter={props.defaultConversationFilter}
			onNewSession={model.actions.newSession}
			onSectionContextMenu={model.actions.openContextMenu}
			projectOrigins={props.projectOrigins}
			scrollParent={props.scrollParent}
			onRenameSession={props.onRenameSession}
			onSelectSession={props.onSelectSession}
			sessions={props.sessions}
			loading={props.sessionsLoading}
		/>
	);
	if (props.groupByStatus) {
		return (
			<StatusConversationSectionView
				list={list}
				moreLabel={model.labels.more}
				onMoreClick={model.actions.openMoreMenu}
			/>
		);
	}
	return (
		<DefaultConversationSectionView
			actionsAlwaysVisible={isEmpty}
			className={props.className}
			count={props.sessionsLoading ? undefined : props.count}
			labels={model.labels}
			list={list}
			onMoreClick={model.actions.openMoreMenu}
			onNewSession={model.actions.newSession}
			onOpenChange={setOpen}
			onOpenContextMenu={model.actions.openContextMenu}
			open={open}
		/>
	);
}
