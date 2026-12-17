import type { InstalledPlugin } from "../../preload/api-types/plugins.js";
import { agentBlueprintRegistry } from "../agent-profiles/agent-blueprint-registry.js";
import { followPluginAgentPresets } from "../agent-profiles/plugin-agent-preset-sync.js";
import { getAppLanguage } from "../i18n/index.js";
import { getAppLogger } from "../logger.js";
import { agentTeamStore } from "./agent-team-store.js";
import { pluginTeamId } from "./plugin-team-preset-reconcile.js";
import { buildPluginTeamPresets, pluginTeamPresetRegistry } from "./plugin-team-presets.js";

const log = getAppLogger("agent-teams");

let following = false;

/**
 * 团队预设跟着智能体预设刷新：成员要按已经解析出来的智能体装配，所以排在 blueprint 注册表之后；
 * 插件或界面语言变化时再把团队配置重铺一遍。
 */
export function initPluginTeamPresetSync(): void {
	if (following) return;
	following = true;
	followPluginAgentPresets({
		refresh: refreshPluginTeamPresets,
		resync: () => void agentTeamStore.syncPluginPresets(),
	});
}

function refreshPluginTeamPresets(plugins: readonly InstalledPlugin[]): void {
	const teams = buildPluginTeamPresets(
		{ plugins, locale: getAppLanguage(), logger: log },
		agentBlueprintRegistry.listPluginAgents(),
	);
	pluginTeamPresetRegistry.replace(teams, collectDeclaredTeamIds(plugins));
}

/** 已安装插件（含禁用）声明过的团队 id，含历史 id。 */
function collectDeclaredTeamIds(plugins: readonly InstalledPlugin[]): ReadonlySet<string> {
	const ids = new Set<string>();
	for (const plugin of plugins) {
		for (const team of plugin.agent?.teams ?? []) {
			ids.add(pluginTeamId(plugin.id, team.id));
			for (const legacy of team.legacyIds ?? []) ids.add(legacy);
		}
	}
	return ids;
}
