import { i18n } from "@shared/i18n";
import { newSessionProjectRequestAtom } from "@shared/store/project-atoms";
import {
	loadSessionInputDraft,
	newSessionInputDraftKey,
	persistCurrentSessionInputDraft,
	prefillNewSessionInputDraft,
} from "@shared/store/session-input-draft";
import { selectedSpaceAtom } from "@shared/store/spaces";
import { getDefaultStore } from "jotai";

const DEFAULT_PROJECT_NAME = "my-plugin";
const MAX_PROJECT_NAME_LENGTH = 40;
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/**
 * 插件名称 → 项目（文件夹）名。中文和空格可以照用；路径里有 `%`、`?`、`#` 时 Vite 构建或开发服务器会失败，
 * 其他符号在 Windows 命令行和 glob 里也有特殊含义，所以只留文字、数字、空格和 `-` `_` `.`。
 */
export function pluginProjectName(pluginName: string): string {
	const cleaned = [
		...pluginName
			.normalize("NFC")
			.replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ")
			.replace(/ +/g, " "),
	]
		.slice(0, MAX_PROJECT_NAME_LENGTH)
		.join("")
		.replace(/^[ .]+|[ .]+$/g, "");
	return !/[\p{L}\p{N}]/u.test(cleaned) || WINDOWS_RESERVED_NAME.test(cleaned) ? DEFAULT_PROJECT_NAME : cleaned;
}

export interface PluginRequest {
	readonly idea: string;
	/** 用户起的插件名称，原样交给 Agent；没起时为空，由 Agent 提议。 */
	readonly name: string;
}

interface RegisteredProject {
	readonly path: string;
	readonly name?: string;
}

/** 新建项目会沿用同名文件夹，所以要避开所有登记过的名字和目录，包括已归档的。 */
export function nextPluginProjectName(pluginName: string, projects: readonly RegisteredProject[]): string {
	const base = pluginProjectName(pluginName);
	const taken = new Set(
		projects
			.flatMap((project) => [project.name, project.path.split(/[\\/]/).filter(Boolean).pop()])
			.filter((name): name is string => Boolean(name))
			.map((name) => name.normalize("NFC").toLowerCase()),
	);
	let name = base;
	for (let index = 2; taken.has(name.toLowerCase()); index += 1) name = `${base}-${index}`;
	return name;
}

/** 用户没发出的草稿保留在请求后面。 */
function prefillRequest(cwd: string, request: string): void {
	persistCurrentSessionInputDraft();
	const draft = loadSessionInputDraft(newSessionInputDraftKey(cwd, getDefaultStore().get(selectedSpaceAtom))).text;
	if (draft.includes(request)) return;
	prefillNewSessionInputDraft(cwd, draft.trim() ? `${request}\n\n${draft}` : request);
}

/**
 * 把「做一个插件」预填到新会话，并选好一个待创建的独立项目；用户点发送时才真正建目录。
 * 必须在跳转前调用。想法和名称直接拼接而不走插值，避免用户写的 `$t(…)` 被当成 i18n 语法。
 */
export function preparePluginChat(cwd: string, request: PluginRequest, projects: readonly RegisteredProject[]): void {
	const name = request.name.trim();
	const nameLine = name ? `\n${i18n.t("abilities:createPlugin.namePrompt")}${name}` : "";
	prefillRequest(cwd, `${i18n.t("abilities:createPlugin.pluginPrompt")}${request.idea.trim()}${nameLine}`);
	getDefaultStore().set(newSessionProjectRequestAtom, { cwd, name: nextPluginProjectName(name, projects) });
}

/** 想法其实更适合做成技能时用；技能不需要单独的项目。必须在跳转前调用。 */
export function prepareSkillChat(cwd: string, idea: string): void {
	prefillRequest(cwd, `${i18n.t("abilities:createPlugin.skillPrompt")}${idea.trim()}`);
}
