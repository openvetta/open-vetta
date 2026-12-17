import type {
	AgentProfile,
	AgentTeamDocument,
	TeamDefinition,
	TeamMember,
	TeamMemberAssignment,
} from "@vetta/agent-team";
import {
	allocateMentionHandle,
	deterministicPresetId,
	reconcilePluginAgentPresets,
	sameResource,
} from "../agent-profiles/plugin-agent-preset-reconcile.js";
import type { PluginAgentPreset } from "../agent-profiles/plugin-agent-presets.js";
import type { PluginTeamPreset, PluginTeamPresetMember } from "./plugin-team-presets.js";

/**
 * 已安装插件（**含禁用**）声明过的预设标识。
 *
 * 清理的判据只能是「还有没有插件声明它」，不能是「当前解析得出来吗」：插件被禁用时它的
 * 预设整体不解析，照后者会把用户只是临时关掉的插件资产一次清光。
 */
export interface PluginPresetDeclarations {
	/** 智能体的 blueprint id，含提供方声明的历史 id。 */
	readonly agentBlueprintIds: ReadonlySet<string>;
	/** 团队 id，含历史 id。 */
	readonly teamIds: ReadonlySet<string>;
}

export interface PluginPresetReconcileInput {
	readonly document: AgentTeamDocument;
	/** 当前已启用插件贡献的智能体。 */
	readonly agents: readonly PluginAgentPreset[];
	/** 当前已启用插件贡献的团队。 */
	readonly teams: readonly PluginTeamPreset[];
	/** 缺省视为「只有上面这些预设被声明过」，其余插件资产一律判为残骸。 */
	readonly declarations?: PluginPresetDeclarations;
	readonly now?: () => number;
}

export interface PluginPresetReconcileResult {
	readonly document: AgentTeamDocument;
	readonly installedAgentIds: readonly string[];
	readonly installedTeamIds: readonly string[];
	readonly removedAgentIds: readonly string[];
	readonly removedTeamIds: readonly string[];
}

/**
 * 把 Team 配置里属于插件的那一部分对齐成清单此刻的样子：库里的档案按智能体档案的同一套规则
 * 对齐（{@link reconcilePluginAgentPresets}），团队在此之上按清单重铺。
 *
 * 团队同样由提供方 1:1 维护：清单里不再声明的插件团队被清掉，引用了被清理档案的成员被摘掉，
 * 整支队都指向它时连队一起撤。
 *
 * 返回 undefined 表示配置已经与清单一致，调用方不必写盘。
 */
export function reconcilePluginTeamPresets(input: PluginPresetReconcileInput): PluginPresetReconcileResult | undefined {
	const now = input.now?.() ?? Date.now();
	const declarations = input.declarations ?? declarationsOf(input.agents, input.teams);
	const library = input.document.agents.filter((agent) => agent.scope.kind === "library");
	const profiles = reconcilePluginAgentPresets({
		profiles: library.map(({ scope: _scope, copiedFrom: _copiedFrom, ...profile }) => profile),
		presets: input.agents,
		declaredBlueprintIds: declarations.agentBlueprintIds,
		now: () => now,
	});
	const agents: readonly AgentProfile[] = profiles
		? [
				...profiles.profiles.map((profile) => ({ ...profile, scope: { kind: "library" as const } })),
				...input.document.agents.filter((agent) => agent.scope.kind === "team"),
			]
		: input.document.agents;
	const dropped = dropUndeclaredTeams(
		{ ...input.document, agents },
		new Set(profiles?.removedIds ?? []),
		declarations.teamIds,
	);
	const applied = applyPluginTeamPresets(dropped.document, input.teams, now);

	if (!profiles && !applied && dropped.removedTeamIds.length === 0) return undefined;
	const document = applied?.document ?? dropped.document;
	return {
		document: { ...document, revision: input.document.revision + 1 },
		installedAgentIds: profiles?.installedIds ?? [],
		installedTeamIds: applied?.installedTeamIds ?? [],
		removedAgentIds: profiles?.removedIds ?? [],
		removedTeamIds: dropped.removedTeamIds,
	};
}

/** 没有单独给出声明集合时，按「当前这批预设就是全部声明」推导。 */
function declarationsOf(
	agents: readonly PluginAgentPreset[],
	teams: readonly PluginTeamPreset[],
): PluginPresetDeclarations {
	return {
		agentBlueprintIds: new Set(agents.flatMap((preset) => [preset.blueprint.id, ...preset.legacyBlueprintIds])),
		teamIds: new Set(
			teams.flatMap((preset) => [pluginTeamId(preset.pluginId, preset.teamId), ...preset.legacyTeamIds]),
		),
	};
}

/**
 * 清掉再没有插件声明的插件团队，并把被清理的档案从用户自建的团队里摘干净。团队内的档案副本
 * 跟着团队的生命周期走。
 */
function dropUndeclaredTeams(
	document: AgentTeamDocument,
	removedAgentIds: ReadonlySet<string>,
	declaredTeamIds: ReadonlySet<string>,
): { readonly document: AgentTeamDocument; readonly removedTeamIds: readonly string[] } {
	const removedTeamIds = new Set(
		document.teams
			.filter((team) => team.source !== undefined && !declaredTeamIds.has(team.id))
			.map((team) => team.id),
	);
	if (removedAgentIds.size === 0 && removedTeamIds.size === 0) return { document, removedTeamIds: [] };

	const teams: TeamDefinition[] = [];
	for (const team of document.teams) {
		if (removedTeamIds.has(team.id)) continue;
		const members = team.members.filter((member) => !removedAgentIds.has(member.binding.agentProfileId));
		if (members.length === team.members.length) {
			teams.push(team);
			continue;
		}
		if (members.length === 0) {
			removedTeamIds.add(team.id);
			continue;
		}
		teams.push({
			...team,
			revision: team.revision + 1,
			leaderMemberId: members.some((member) => member.id === team.leaderMemberId)
				? team.leaderMemberId
				: members[0]!.id,
			members,
		});
	}
	const agents = document.agents.filter(
		(agent) => !(agent.scope.kind === "team" && removedTeamIds.has(agent.scope.teamId)),
	);
	return { document: { ...document, agents, teams }, removedTeamIds: [...removedTeamIds] };
}

function applyPluginTeamPresets(
	document: AgentTeamDocument,
	presets: readonly PluginTeamPreset[],
	now: number,
): { readonly document: AgentTeamDocument; readonly installedTeamIds: readonly string[] } | undefined {
	const teams = [...document.teams];
	const installedTeamIds: string[] = [];
	let changed = false;
	for (const preset of presets) {
		const index = findPresetTeam(teams, preset);
		const current = index >= 0 ? teams[index]! : undefined;
		const next = presetTeam(preset, current, document.agents, now);
		if (!next) {
			// 成员的档案还没到位（多半是跨插件引用的提供方没装）。这支队这一轮不发；提供方到位后
			// 的那次同步会把它补上。
			continue;
		}
		if (!current) {
			teams.push(next);
			installedTeamIds.push(next.id);
			changed = true;
			continue;
		}
		if (sameResource(current, next)) continue;
		teams[index] = next;
		changed = true;
	}
	return changed ? { document: { ...document, teams }, installedTeamIds } : undefined;
}

function findPresetTeam(teams: readonly TeamDefinition[], preset: PluginTeamPreset): number {
	const claimable = new Set<string>([pluginTeamId(preset.pluginId, preset.teamId), ...preset.legacyTeamIds]);
	return teams.findIndex((team) => claimable.has(team.id));
}

function presetTeam(
	preset: PluginTeamPreset,
	current: TeamDefinition | undefined,
	agents: readonly AgentProfile[],
	now: number,
): TeamDefinition | undefined {
	const members = presetTeamMembers(preset, current, agents);
	if (!members) return undefined;
	const id = current?.id ?? pluginTeamId(preset.pluginId, preset.teamId);
	return {
		id,
		revision: current ? current.revision + 1 : 1,
		name: preset.name,
		description: preset.description,
		leaderMemberId: members[0]!.id,
		members,
		orchestrationPolicyId: current?.orchestrationPolicyId ?? "leader-delegates-v1",
		contextPolicyId: current?.contextPolicyId ?? "public-results-v1",
		source: { kind: "plugin", pluginId: preset.pluginId, ...preset.textKeys },
		createdAt: current?.createdAt ?? now,
		updatedAt: now,
	};
}

/**
 * 按清单重排阵容。解析不到必选成员时返回 undefined，整支队这一轮不发。
 *
 * 成员 id 优先沿用既有那一名同岗成员的 id：运行时状态与会话记录按成员 id 索引，换 id 会让
 * 存量会话里的那名成员失联。存量团队里的成员 id 曾按下标推导，正是靠这一步继续认它。
 */
function presetTeamMembers(
	preset: PluginTeamPreset,
	current: TeamDefinition | undefined,
	agents: readonly AgentProfile[],
): TeamMember[] | undefined {
	const members: TeamMember[] = [];
	const handles = new Set<string>();
	for (const [index, member] of preset.members.entries()) {
		const profile = findLibraryProfile(agents, member.blueprintId);
		if (!profile) return undefined;
		const slotId = pluginTeamMemberId(preset.pluginId, preset.teamId, member.slotKey);
		const existing = current?.members.find(
			(candidate) => candidate.id === slotId || candidate.binding.agentProfileId === profile.id,
		);
		const assignment = memberAssignment(preset, member, index);
		members.push({
			id: existing?.id ?? slotId,
			handle: allocateMentionHandle(profile.mentionHandle, handles),
			binding: { kind: "reference", agentProfileId: profile.id },
			...(assignment ? { assignment } : {}),
		});
	}
	return members.length > 0 ? members : undefined;
}

/**
 * 一名成员的团队内交待。
 *
 * 队长带的是团队级的流水线任务书（`workflow`），其余成员各带自己的 `instructions`——清单校验
 * 已经拦过「队长又写自己的任务书」，所以这里两者不会同时出现。
 */
function memberAssignment(
	preset: PluginTeamPreset,
	member: PluginTeamPresetMember,
	index: number,
): TeamMemberAssignment | undefined {
	const instructions = index === 0 ? preset.workflow : member.instructions;
	const responsibility = member.responsibility.trim();
	if (!responsibility && !instructions?.trim()) return undefined;
	return {
		...(responsibility ? { responsibility } : {}),
		...(instructions?.trim() ? { instructions } : {}),
	};
}

/** 只认提供方铺下的那一份：用户基于同一人设自建的档案不该被拉进插件团队。 */
function findLibraryProfile(agents: readonly AgentProfile[], blueprintId: string): AgentProfile | undefined {
	return agents.find(
		(agent) => agent.scope.kind === "library" && agent.blueprintId === blueprintId && agent.source !== undefined,
	);
}

export function pluginTeamId(pluginId: string, teamId: string): string {
	return deterministicPresetId("team", `${pluginId}:${teamId}`);
}

/**
 * 成员 id 由**槽位**推导，不由占槽的人推导。
 *
 * 槽位稳定、占槽的人可替换：角色槽位换了提供方、阵容中间插了一个人，已有成员的 id 都不该跟着
 * 漂——它们身上挂着运行时状态。
 */
function pluginTeamMemberId(pluginId: string, teamId: string, slotKey: string): string {
	return deterministicPresetId("team-member", `${pluginId}:${teamId}:${slotKey}`);
}
