import type { ToolCallBlock } from "@shared/store/atoms";

export type GroupClauseKind =
	| "editedNames"
	| "editedCount"
	| "commands"
	| "tools"
	| "reads"
	| "searches"
	| "webSearches"
	| "pages"
	| "skills";

/** One thing a group of calls did; `names` is set only for the kinds that name what they touched. */
export interface GroupClause {
	readonly kind: GroupClauseKind;
	readonly count: number;
	readonly names?: readonly string[];
}

const EDIT_TOOLS = new Set(["edit", "write"]);
const RUN_TOOLS = new Set(["bash", "shell"]);
const EXPLORE_KINDS: ReadonlyMap<string, GroupClauseKind> = new Map([
	["read", "reads"],
	["grep", "searches"],
	["glob", "searches"],
	["find", "searches"],
	["ls", "searches"],
	["dir_tree", "searches"],
	["tree", "searches"],
	["web_search", "webSearches"],
	["web_fetch", "pages"],
	["invoke_skill", "skills"],
]);
/** Bookkeeping calls say nothing about the work done. */
const UNCOUNTED_TOOLS = new Set(["progress", "todo", "tool_search"]);
const MAX_NAMED_FILES = 2;

/** Whether one call on its own reads as a summary row, instead of the tool's own row. */
export function isSummarizedTool(toolName: string): boolean {
	return EDIT_TOOLS.has(toolName) || RUN_TOOLS.has(toolName) || EXPLORE_KINDS.has(toolName);
}

function pathOf(block: ToolCallBlock): string | null {
	const path = block.args.file_path ?? block.args.path;
	return typeof path === "string" && path.length > 0 ? path : null;
}

function fileName(path: string): string {
	return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

/**
 * What a group of finished calls did, most consequential first: changed files, commands, other
 * tools, then looking around. A file counts once however often it was touched.
 */
export function summarizeToolGroup(
	blocks: readonly ToolCallBlock[],
	toolName: (block: ToolCallBlock) => string,
): GroupClause[] {
	const edited = new Set<string>();
	const read = new Set<string>();
	const tools = new Set<string>();
	const counts = new Map<GroupClauseKind, number>();
	const add = (kind: GroupClauseKind): void => {
		counts.set(kind, (counts.get(kind) ?? 0) + 1);
	};
	for (const block of blocks) {
		if (UNCOUNTED_TOOLS.has(block.toolName) || block.status === "cancelled") continue;
		const explore = EXPLORE_KINDS.get(block.toolName);
		if (EDIT_TOOLS.has(block.toolName)) {
			// A failed edit changed nothing.
			const path = pathOf(block);
			if (path && block.status === "success") edited.add(path);
		} else if (RUN_TOOLS.has(block.toolName)) add("commands");
		else if (explore === "reads") read.add(pathOf(block) ?? block.toolCallId);
		else if (explore) add(explore);
		else tools.add(toolName(block));
	}

	const clauses: GroupClause[] = [];
	if (edited.size > MAX_NAMED_FILES) clauses.push({ kind: "editedCount", count: edited.size });
	else if (edited.size > 0) {
		clauses.push({ kind: "editedNames", count: edited.size, names: [...edited].map(fileName) });
	}
	const commands = counts.get("commands");
	if (commands) clauses.push({ kind: "commands", count: commands });
	if (tools.size > 0) clauses.push({ kind: "tools", count: tools.size, names: [...tools] });
	if (read.size > 0) clauses.push({ kind: "reads", count: read.size });
	for (const kind of ["searches", "webSearches", "pages", "skills"] as const) {
		const count = counts.get(kind);
		if (count) clauses.push({ kind, count });
	}
	return clauses;
}
