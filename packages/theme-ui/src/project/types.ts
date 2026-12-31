/** Plain session row data for project sidebar views (host maps domain types). */
export interface ProjectSessionRowItem {
	path: string;
	label: string;
	active: boolean;
	renaming: boolean;
	running: boolean;
	scheduled: boolean;
}

export type ProjectTypeIconKey = "normal" | "flowing" | "batch";

export const PROJECT_TYPE_ICONS: Record<ProjectTypeIconKey, string> = {
	normal: "icon-[tabler--folder]",
	flowing: "icon-[solar--transfer-horizontal-linear]",
	batch: "icon-[tabler--folders]",
};

export const REMOTE_PROJECT_ICON = "icon-[tabler--folder-share]";
/** 不属于任何项目的会话，与项目图标同一套。 */
export const NO_PROJECT_ICON = "icon-[tabler--message-circle]";

export const DEFAULT_VISIBLE_SESSIONS = 5;
export const VIRTUAL_SESSION_ROW_HEIGHT = 29;
export const VIRTUAL_SESSION_OVERSCAN = 120;
