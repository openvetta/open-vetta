import type { DefaultConversationFilter, Project } from "@shared/store/atoms";
import { cn } from "@shared/lib/utils";
import type { ReactNode } from "react";
import { DefaultConversationSectionView } from "@vetta-org/theme-ui/project/DefaultConversationSectionView";
import { DefaultConversationFilterSelect } from "../../filters/DefaultConversationFilterSelect";
import { useDefaultConversationSectionModel } from "../../../../hooks/useDefaultConversationSectionModel";
import { DefaultSessionList } from "./DefaultSessionList";
import type { SidebarConversationInfo } from "../../../../services/sidebar-conversation-projection";
import type { SidebarConversationOrigin } from "../../../../services/sidebar-flat-conversations";

interface DefaultConversationSectionProps {
	activeSessionPath: string;
	className?: string;
	defaultConversationFilter: DefaultConversationFilter;
	/** 标题行上额外的操作（如合并时的「添加项目」）。 */
	headerActions?: ReactNode;
	listClassName?: string;
	onNewSession: (cwd: string) => void;
	onRenameSession: (cwd: string, sessionPath: string, name: string) => void;
	onSelectSession: (cwd: string, session: SidebarConversationInfo) => void;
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
	const isEmpty = !props.sessionsLoading && props.sessions.length === 0;
	return (
		<DefaultConversationSectionView
			actionsAlwaysVisible={isEmpty}
			className={props.className}
			filterSelect={<DefaultConversationFilterSelect />}
			headerActions={props.headerActions}
			labels={model.labels}
			list={
				<DefaultSessionList
					activeSessionPath={props.activeSessionPath}
					className={cn("project-list-containment -mx-1.5 px-1.5", props.listClassName)}
					cwd={props.project.cwd}
					filter={props.defaultConversationFilter}
					onNewSession={model.actions.newSession}
					projectOrigins={props.projectOrigins}
					scrollParent={props.scrollParent}
					onRenameSession={props.onRenameSession}
					onSelectSession={props.onSelectSession}
					sessions={props.sessions}
					loading={props.sessionsLoading}
				/>
			}
			onMoreClick={model.actions.openMoreMenu}
			onNewSession={model.actions.newSession}
			onOpenContextMenu={model.actions.openContextMenu}
			showNewSession
		/>
	);
}
