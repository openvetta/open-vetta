import { projectContextMenuAtom, type Project } from "@shared/store/atoms";
import { sidebarClawOpenAtom } from "@shared/store/sidebar-sections";
import {
	SidebarProjectDisclosureContent,
	SidebarProjectDisclosureTrigger,
} from "@vetta-org/theme-ui/project/SidebarProjectDisclosure";
import { SidebarSectionActionButton } from "@vetta-org/theme-ui/sidebar/SidebarSectionActionButton";
import { useAtom, useSetAtom } from "jotai";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { SidebarConversationInfo } from "../../../../services/sidebar-conversation-projection";
import { DefaultSessionList } from "./DefaultSessionList";

interface ClawSectionProps {
	activeSessionPath: string;
	loading: boolean;
	onRenameSession: (cwd: string, sessionPath: string, name: string) => void;
	onSelectSession: (cwd: string, session: SidebarConversationInfo) => void;
	/** Claw 的伪项目，cwd 是 im-gateway 自己的目录。 */
	project: Project;
	scrollParent: HTMLElement | null;
	sessions: SidebarConversationInfo[];
}

/** 来自微信、飞书等渠道的 Claw 对话，独立成段。 */
export function ClawSection(props: ClawSectionProps): JSX.Element {
	const { t } = useTranslation("project");
	const [open, setOpen] = useAtom(sidebarClawOpenAtom);
	const setProjectMenu = useSetAtom(projectContextMenuAtom);
	const contentId = useId();
	const { project } = props;

	return (
		<div className="flex flex-col">
			<div
				className="group relative z-10 flex items-center justify-between pb-0.5 pr-1 pt-1"
				onContextMenu={(event) => {
					event.preventDefault();
					setProjectMenu({ x: event.clientX, y: event.clientY, project });
				}}
			>
				<SidebarProjectDisclosureTrigger
					contentId={contentId}
					count={open || props.loading ? undefined : props.sessions.length}
					label={t("filterTabs.claw")}
					open={open}
					onOpenChange={setOpen}
				/>
				<SidebarSectionActionButton
					iconClassName="icon-[solar--menu-dots-bold]"
					label={t("actions.more")}
					onClick={(event) => {
						event.stopPropagation();
						const rect = event.currentTarget.getBoundingClientRect();
						setProjectMenu({ x: rect.left, y: rect.bottom + 4, project });
					}}
				/>
			</div>
			<div className="-mx-1.5">
			<SidebarProjectDisclosureContent id={contentId} open={open}>
				{!props.loading && props.sessions.length === 0 ? (
					<p className="px-4 pb-2 text-[12px] text-muted-foreground">
						{t("sidebar.defaultConversation.emptyClawDescription")}
					</p>
				) : (
					<DefaultSessionList
						className="project-list-containment px-1.5"
						activeSessionPath={props.activeSessionPath}
						cwd={project.cwd}
						filter="claw"
						loading={props.loading}
						onRenameSession={props.onRenameSession}
						onSelectSession={props.onSelectSession}
						scrollParent={props.scrollParent}
						sessions={props.sessions}
					/>
				)}
			</SidebarProjectDisclosureContent>
			</div>
		</div>
	);
}
