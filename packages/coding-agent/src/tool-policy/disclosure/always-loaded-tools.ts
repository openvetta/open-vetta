import type { ToolOrigin } from "./contracts.js";
import { TOOL_SEARCH_TOOL_NAME } from "./tool-search-name.js";

/**
 * Built-in tools sent in full whenever they are eligible; every other tool is loaded on demand.
 * The value says why the tool earns its fixed cost. Edit the always-loaded set here only.
 */
export const ALWAYS_LOADED_TOOLS = Object.freeze({
	read: "Core coding; the skills section also depends on read or invoke_skill.",
	bash: "Core coding; most guidelines branch on the command tool.",
	shell: "Core coding; the Windows command tool.",
	edit: "Core coding.",
	write: "Core coding.",
	grep: "Core exploration.",
	glob: "Core exploration.",
	dir_tree: "Core exploration; a guideline steers tree views to it.",
	find: "Explicit-only; appears only when a caller names it.",
	ls: "Explicit-only; appears only when a caller names it.",
	task_output: "Contract of run_in_background, which the bash description and guidelines name.",
	task_stop: "Contract of run_in_background, which the bash description and guidelines name.",
	current_time: "Tiny schema; a guideline steers every time question to it.",
	progress: "High-frequency status update.",
	todo: "High-frequency planning; workflow children rely on it.",
	invoke_skill: "Entry point for skills.",
	ask_user_question: "High-frequency clarification.",
	exit_plan_mode: "The only way out of plan mode.",
	kb_write_page: "The task itself in knowledge mode.",
	kb_filter_by_tags: "The task itself in knowledge mode.",
	kb_list_available_tags: "The task itself in knowledge mode.",
	memory: "Memory mode expects proactive saves.",
	im_send_attachment: "The only way to deliver a file in the IM scenario.",
} as const satisfies Readonly<Record<string, string>>);

/** Session tools define the Session's role (team, child report), so they always ship in full. */
export function isAlwaysLoaded(name: string, origin: ToolOrigin): boolean {
	if (name === TOOL_SEARCH_TOOL_NAME) return true;
	if (origin.kind === "session") return true;
	return origin.kind === "builtin" && Object.hasOwn(ALWAYS_LOADED_TOOLS, name);
}
