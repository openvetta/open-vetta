import type { InstalledPlugin } from "../../preload/api-types/plugins.js";
import { pluginBlueprintId } from "../../shared/agent-profiles.js";
import { getAppLanguage, onAppLanguageChanged } from "../i18n/index.js";
import { getAppLogger } from "../logger.js";
import { listPlugins, onPluginsChanged } from "../plugins/plugin-catalog.js";
import { agentBlueprintRegistry } from "./agent-blueprint-registry.js";
import { agentProfileStore } from "./agent-profile-store.js";
import { buildPluginAgentPresets } from "./plugin-agent-presets.js";

const log = getAppLogger("agent-profiles");

/** Something else derived from plugin manifests that follows the agent presets. */
export interface PluginPresetFollower {
	/** Rebuilds its presets once the blueprint registry holds the current agents. */
	refresh(plugins: readonly InstalledPlugin[]): void;
	/** Reapplies its presets to stored data after plugins or the UI language changed. */
	resync(): void;
}

const followers = new Set<PluginPresetFollower>();
let subscribed = false;
/** The plugin list of the last successful refresh, replayed to a follower that joins later. */
let refreshedPlugins: readonly InstalledPlugin[] | undefined;

/** Lets another store follow preset refreshes; it catches up with the last refresh right away. */
export function followPluginAgentPresets(follower: PluginPresetFollower): () => void {
	followers.add(follower);
	if (refreshedPlugins) refreshFollower(follower, refreshedPlugins);
	return () => followers.delete(follower);
}

/** 按当前已启用的插件重建 blueprint 注册表。 */
export function refreshPluginAgentPresets(): void {
	let plugins: readonly InstalledPlugin[];
	try {
		plugins = listPlugins();
		const agents = buildPluginAgentPresets({ plugins, locale: getAppLanguage(), logger: log });
		agentBlueprintRegistry.replacePluginPresets(
			agents,
			plugins.filter((plugin) => plugin.enabled).map((plugin) => plugin.id),
			collectDeclaredBlueprintIds(plugins),
		);
		log.debug?.("plugin agent presets refreshed", { agents: agents.length });
	} catch (error) {
		// 读不出插件预设只该让插件智能体暂时缺席，不能连用户自建的智能体一起拖垮。
		log.error("failed to refresh plugin agent presets", { error: errorMessage(error) });
		return;
	}
	refreshedPlugins = plugins;
	for (const follower of followers) refreshFollower(follower, plugins);
}

function refreshFollower(follower: PluginPresetFollower, plugins: readonly InstalledPlugin[]): void {
	try {
		follower.refresh(plugins);
	} catch (error) {
		log.error("failed to refresh a plugin preset follower", { error: errorMessage(error) });
	}
}

/**
 * 收齐**已安装**插件声明过的智能体 blueprint id——禁用的也算，历史 id 一并收进来。
 *
 * 这是清理残骸唯一的判据：清单里不再声明的档案才该消失，用户临时禁用插件不该让它的档案被当成
 * 残骸清掉；被接管过的存量档案也不该在下一次同步里被误判。
 */
export function collectDeclaredBlueprintIds(plugins: readonly InstalledPlugin[]): ReadonlySet<string> {
	const ids = new Set<string>();
	for (const plugin of plugins) {
		for (const agent of plugin.agent?.agents ?? []) {
			ids.add(pluginBlueprintId(plugin.id, agent.id));
			for (const legacy of agent.legacyIds ?? []) ids.add(legacy);
		}
	}
	return ids;
}

/**
 * 建立「插件变更或界面语言变更 → 重建 blueprint → 重铺档案库」的订阅，并立即重建一次。
 *
 * 必须早于第一次读档案：首次读取要按当前可用的插件 blueprint 决定铺什么，注册表是空的就等于
 * 所有插件智能体都「不可用」。
 *
 * 重铺不能省：注册表只是主进程的一张解析表，用户看到的智能体来自已经读进内存的档案库。热重载时
 * 只刷注册表，列表会一直停在旧阵容直到重启 App。
 */
export function initPluginAgentPresetSync(): void {
	if (!subscribed) {
		subscribed = true;
		const resync = () => {
			refreshPluginAgentPresets();
			void agentProfileStore.syncPluginPresets();
			for (const follower of followers) follower.resync();
		};
		onPluginsChanged(resync);
		// 档案里的名字与描述按界面语言落盘（会话名、模型读的都是它），切语言要重铺一次。
		onAppLanguageChanged(resync);
	}
	refreshPluginAgentPresets();
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
