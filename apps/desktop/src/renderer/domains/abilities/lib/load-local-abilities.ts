import type {
	AbilityLedger,
	InstalledPlugin,
	InstalledSkill,
	LocalAbilityPresentations,
	SkillInfo,
} from "@preload/api";
import { isReadonlyLocalSkillSource } from "./local-skill-source-policy";

/** 本机的安装态：台账与技能、插件、MCP 三条安装轨道。 */
export interface LocalAbilities {
	readonly ledger: AbilityLedger;
	readonly localPresentations: LocalAbilityPresentations;
	readonly skillManifest: Record<string, InstalledSkill>;
	readonly localSkills: SkillInfo[];
	readonly swarmSkillColors: Readonly<Record<string, number>>;
	readonly plugins: InstalledPlugin[];
	readonly mcpSetupStatus: Record<string, boolean>;
}

export async function loadLocalAbilities(): Promise<LocalAbilities> {
	const [ledger, localPresentations, skillManifest, skills, plugins, mcpSetupStatus] = await Promise.all([
		window.vetta.abilities.getLedger(),
		window.vetta.abilities.listLocalPresentations(),
		window.vetta.skills.getMarketManifest(),
		window.vetta.skills.list(),
		// 能力市场不按工作模式过滤：另一模式下已装的插件仍要出现在「我的」。
		window.vetta.plugins.listAll(),
		window.vetta.abilities.getOpenMcpSetupStatus(),
	]);
	return {
		ledger,
		localPresentations,
		skillManifest,
		// 插件技能一般只在插件详情里出现；带蜂巢标记的要进「蜂巢技能」栏，一并留下。
		localSkills: skills.filter(
			(skill) => isReadonlyLocalSkillSource(skill.source) || (skill.source === "plugin" && skill.swarm),
		),
		swarmSkillColors: Object.fromEntries(
			skills.flatMap((skill) => (skill.swarm ? [[skill.name, skill.swarm.color]] : [])),
		),
		plugins,
		mcpSetupStatus,
	};
}
