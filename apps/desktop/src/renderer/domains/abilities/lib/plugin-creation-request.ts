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

/** 同时是文件夹名：只用 ASCII，构建工具链不会因为路径里的字符出问题。 */
const PLUGIN_PROJECT_NAME = "my-plugin";

interface RegisteredProject {
	readonly path: string;
	readonly name?: string;
}

/** 新建项目会沿用同名文件夹，所以要避开所有登记过的名字和目录，包括已归档的。 */
export function nextPluginProjectName(projects: readonly RegisteredProject[]): string {
	const taken = new Set(
		projects
			.flatMap((project) => [project.name, project.path.split(/[\\/]/).filter(Boolean).pop()])
			.filter((name): name is string => Boolean(name))
			.map((name) => name.toLowerCase()),
	);
	let name = PLUGIN_PROJECT_NAME;
	for (let index = 2; taken.has(name); index += 1) name = `${PLUGIN_PROJECT_NAME}-${index}`;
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
 * 必须在跳转前调用。想法直接拼接而不走插值，避免用户写的 `$t(…)` 被当成 i18n 语法。
 */
export function preparePluginChat(cwd: string, idea: string, projects: readonly RegisteredProject[]): void {
	prefillRequest(cwd, `${i18n.t("abilities:createPlugin.pluginPrompt")}${idea.trim()}`);
	getDefaultStore().set(newSessionProjectRequestAtom, { cwd, name: nextPluginProjectName(projects) });
}

/** 想法其实更适合做成技能时用；技能不需要单独的项目。必须在跳转前调用。 */
export function prepareSkillChat(cwd: string, idea: string): void {
	prefillRequest(cwd, `${i18n.t("abilities:createPlugin.skillPrompt")}${idea.trim()}`);
}
