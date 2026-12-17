import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import type { InstalledPlugin } from "../../preload/api-types/plugins.js";
import { type AgentBlueprint, EMPTY_AGENT_ABILITIES, pluginBlueprintId } from "../../shared/agent-profiles.js";

/**
 * 解析 manifest 里的 `%key%` 占位，语义对齐 SDK 的 resolvePluginText。
 *
 * 刻意不 import SDK 的实现：那个 barrel 会把 React 一起拽进主进程包。规则只有「整串
 * 恰好是 %key% 才查表，否则原样返回」这一条，抄十行比拖一个 UI 依赖划算。
 */
export function resolvePluginText(
	raw: string,
	locales: Record<string, Record<string, string>>,
	locale: string,
	defaultLocale: string,
): string {
	const key = pluginTextKey(raw);
	if (key === undefined) return raw;
	return locales[locale]?.[key] ?? locales[defaultLocale]?.[key] ?? key;
}

/** 整串恰好是 `%key%` 时取出 key；字面量返回 undefined。 */
function pluginTextKey(raw: string | undefined): string | undefined {
	return raw ? /^%([^%]+)%$/.exec(raw)?.[1] : undefined;
}

/**
 * 名称与描述的语言包 key，随档案落盘。
 *
 * 档案里的字面量只能是一种语言，界面拿这两个 key 按当前语言现场解析；字面量写法的插件没有
 * key，也就没什么可切的。
 */
export interface PluginPresetTextKeys {
	readonly nameKey?: string;
	readonly descriptionKey?: string;
}

export function presetTextKeys(name: string, description: string | undefined): PluginPresetTextKeys {
	const nameKey = pluginTextKey(name);
	const descriptionKey = pluginTextKey(description);
	return { ...(nameKey ? { nameKey } : {}), ...(descriptionKey ? { descriptionKey } : {}) };
}

const AVATAR_MEDIA_TYPES: Readonly<Record<string, string>> = Object.freeze({
	".webp": "image/webp",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".svg": "image/svg+xml",
});

/** 单张头像的上限。Blueprint 会整体过一次 IPC，插件塞张壁纸进来不该拖垮列表。 */
const MAX_AVATAR_BYTES = 512 * 1024;

export interface PluginAgentPreset {
	readonly pluginId: string;
	/** 插件内的智能体 id，用于推导稳定的全局 id。 */
	readonly agentId: string;
	readonly blueprint: AgentBlueprint;
	/** 铺档案时用的字面名称（已按界面语言解析，缺译退回插件默认语言）；模型读的就是它。 */
	readonly profileName: string;
	readonly profileDescription: string;
	readonly profileTextKeys: PluginPresetTextKeys;
	readonly mentionHandle: string;
	/** 本智能体接管的历史 blueprint id，用于折算老档案与认领同角色档案。 */
	readonly legacyBlueprintIds: readonly string[];
	/** 本智能体对外供货的角色 slug；别的插件按它引用到这里。 */
	readonly roles: readonly string[];
}

export interface PluginAgentPresetLogger {
	warn(message: string, meta?: Record<string, unknown>): void;
}

export interface BuildPluginAgentPresetsInput {
	readonly plugins: readonly InstalledPlugin[];
	/**
	 * 字面名称与描述按哪种语言落盘。团队名册、会话名都读档案里的字面量，模型看到的也是它，
	 * 所以要跟界面语言一致；缺省用插件自己的默认语言。
	 */
	readonly locale?: string;
	readonly logger: PluginAgentPresetLogger;
	/** 覆盖磁盘读取，仅测试用。 */
	readonly readResource?: (plugin: InstalledPlugin, relativePath: string) => string | undefined;
	readonly readBinaryResource?: (plugin: InstalledPlugin, relativePath: string) => Buffer | undefined;
}

/**
 * 从已启用插件的 manifest 里抽出它们贡献的智能体。
 *
 * 只认已启用的插件：禁用即等同于 blueprint 消失，引用它的用户档案会降级展示。这正是
 * 我们要的语义——用户重新启用插件，一切原样回来，中间不动它的档案。
 */
export function buildPluginAgentPresets(input: BuildPluginAgentPresetsInput): readonly PluginAgentPreset[] {
	const agents: PluginAgentPreset[] = [];
	for (const plugin of input.plugins.filter((candidate) => candidate.enabled)) {
		for (const declared of plugin.agent?.agents ?? []) {
			try {
				agents.push(buildAgentPreset(plugin, declared, input));
			} catch (error) {
				input.logger.warn("skipping a plugin agent contribution", {
					pluginId: plugin.id,
					agentId: declared.id,
					error: errorMessage(error),
				});
			}
		}
	}
	return agents;
}

function buildAgentPreset(
	plugin: InstalledPlugin,
	declared: NonNullable<NonNullable<InstalledPlugin["agent"]>["agents"]>[number],
	input: BuildPluginAgentPresetsInput,
): PluginAgentPreset {
	const systemPrompt = declared.systemPromptPath
		? readTextResource(plugin, declared.systemPromptPath, input)
		: declared.systemPrompt;
	if (!systemPrompt || systemPrompt.trim().length === 0) {
		throw new Error("agent declares neither systemPrompt nor a readable systemPromptPath");
	}

	const defaultLocale = plugin.defaultLocale ?? "zh";
	const locale = input.locale ?? defaultLocale;
	const rawName = declared.name;
	const rawDescription = declared.description ?? "";
	const avatarUrl = declared.avatar ? readAvatarDataUrl(plugin, declared.avatar, input) : undefined;

	const blueprint: AgentBlueprint = {
		id: pluginBlueprintId(plugin.id, declared.id),
		// 插件 blueprint 走字面量，这两个 key 用不到；留空串比留假 key 诚实。
		nameKey: "",
		descriptionKey: "",
		// 原样保留 `%key%`：渲染进程拿插件 locales 现场解析，切语言才能立刻跟上。
		name: rawName,
		description: rawDescription,
		systemPrompt: systemPrompt.trimEnd(),
		defaultAbilities:
			declared.abilities === "own"
				? { ...EMPTY_AGENT_ABILITIES, selectionMode: "custom", plugins: [plugin.id] }
				: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		source: { kind: "plugin", pluginId: plugin.id },
		...(avatarUrl ? { avatarUrl } : {}),
		// 这个智能体存在的意义就是操作它自己的插件，能力面板关不掉它。
		pinnedPlugins: [plugin.id],
	};

	return {
		pluginId: plugin.id,
		agentId: declared.id,
		blueprint,
		profileName: resolvePluginText(rawName, plugin.locales ?? {}, locale, defaultLocale),
		profileDescription: rawDescription
			? resolvePluginText(rawDescription, plugin.locales ?? {}, locale, defaultLocale)
			: "",
		profileTextKeys: presetTextKeys(rawName, rawDescription),
		mentionHandle: declared.mentionHandle ?? declared.id,
		legacyBlueprintIds: declared.legacyIds ?? [],
		roles: declared.roles ?? [],
	};
}

export function readTextResource(
	plugin: InstalledPlugin,
	relativePath: string,
	input: BuildPluginAgentPresetsInput,
): string | undefined {
	if (input.readResource) return input.readResource(plugin, relativePath);
	const target = safeResolve(plugin, relativePath);
	if (!target || !existsSync(target)) return undefined;
	return readFileSync(target, "utf-8");
}

function readAvatarDataUrl(
	plugin: InstalledPlugin,
	relativePath: string,
	input: BuildPluginAgentPresetsInput,
): string | undefined {
	const mediaType = AVATAR_MEDIA_TYPES[extname(relativePath).toLowerCase()];
	if (!mediaType) throw new Error(`unsupported avatar format: ${relativePath}`);
	const content = input.readBinaryResource
		? input.readBinaryResource(plugin, relativePath)
		: readBinaryResource(plugin, relativePath);
	if (!content) throw new Error(`avatar is missing: ${relativePath}`);
	if (content.byteLength > MAX_AVATAR_BYTES) throw new Error(`avatar exceeds ${MAX_AVATAR_BYTES} bytes`);
	// 内联成 data URL 而不是 vetta-plugin:// 地址：系统插件、dev 链接、已安装包各有一套
	// URL 规则，头像只有几十 KB，内联能一次绕开三条分支和版本号/reload token 的时序。
	return `data:${mediaType};base64,${content.toString("base64")}`;
}

function readBinaryResource(plugin: InstalledPlugin, relativePath: string): Buffer | undefined {
	const target = safeResolve(plugin, relativePath);
	if (!target || !existsSync(target)) return undefined;
	return readFileSync(target);
}

/** 越界检查：manifest 里的相对路径不许跳出插件目录。 */
function safeResolve(plugin: InstalledPlugin, relativePath: string): string | undefined {
	const root = plugin.rootPath;
	if (!root) return undefined;
	const target = resolve(root, relativePath);
	if (target !== root && !target.startsWith(`${root}/`) && !target.startsWith(`${root}\\`)) return undefined;
	return target;
}

export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
