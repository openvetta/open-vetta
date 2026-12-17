import { createHash } from "node:crypto";
import { type AgentProfile, normalizeMentionHandle } from "../../shared/agent-profiles.js";
import type { PluginAgentPreset } from "./plugin-agent-presets.js";

export interface PluginAgentPresetReconcileInput {
	readonly profiles: readonly AgentProfile[];
	/** 当前已启用插件贡献的智能体。 */
	readonly presets: readonly PluginAgentPreset[];
	/**
	 * 已安装插件（**含禁用**）声明过的 blueprint id，含提供方声明的历史 id。
	 *
	 * 清理的判据只能是「还有没有插件声明它」，不能是「当前解析得出来吗」：插件被禁用时它的
	 * 预设整体不解析，照后者会把用户只是临时关掉的插件档案一次清光。缺省视为「只有上面这些
	 * 预设被声明过」。
	 */
	readonly declaredBlueprintIds?: ReadonlySet<string>;
	readonly now?: () => number;
}

export interface PluginAgentPresetReconcileResult {
	readonly profiles: readonly AgentProfile[];
	readonly installedIds: readonly string[];
	readonly removedIds: readonly string[];
}

/**
 * 把档案库里属于插件的那一部分，对齐成插件清单此刻的样子。
 *
 * 插件贡献的智能体由提供方 1:1 维护：用户改不动、删不掉，插件升级就用新的整体覆盖旧的。这是
 * **声明式**的：再没有插件声明的插件档案会被清掉，否则上一版铺下的智能体会永远活在用户机器上，
 * 作者再也收不回。插件只是被禁用时，它的档案原样留在列表里降级展示。
 *
 * 返回 undefined 表示档案库已经与清单一致，调用方不必写盘。
 */
export function reconcilePluginAgentPresets(
	input: PluginAgentPresetReconcileInput,
): PluginAgentPresetReconcileResult | undefined {
	const now = input.now?.() ?? Date.now();
	const declared =
		input.declaredBlueprintIds ??
		new Set(input.presets.flatMap((preset) => [preset.blueprint.id, ...preset.legacyBlueprintIds]));
	const removedIds = input.profiles
		.filter((profile) => profile.source !== undefined && !declared.has(profile.blueprintId))
		.map((profile) => profile.id);
	const removed = new Set(removedIds);
	const profiles = input.profiles.filter((profile) => !removed.has(profile.id));
	const applied = applyPluginPresets(profiles, input.presets, now);
	if (!applied && removedIds.length === 0) return undefined;
	return { profiles: applied?.profiles ?? profiles, installedIds: applied?.installedIds ?? [], removedIds };
}

function applyPluginPresets(
	current: readonly AgentProfile[],
	presets: readonly PluginAgentPreset[],
	now: number,
): { readonly profiles: readonly AgentProfile[]; readonly installedIds: readonly string[] } | undefined {
	const profiles = [...current];
	const installedIds: string[] = [];
	let changed = false;

	// 先定下每份预设认领哪一份档案，再分 @handle：只有这一轮真的会被重铺的档案才让出号，
	// 其余档案（含同 blueprint 的用户自建档案）手里的号原样占着，不然重铺出来的号会和它们撞。
	const claims = new Map<PluginAgentPreset, number>();
	const claimed = new Set<number>();
	for (const preset of presets) {
		const index = findPresetProfile(profiles, preset, claimed);
		if (index < 0) continue;
		claims.set(preset, index);
		claimed.add(index);
	}
	// @handle 要在整个智能体库里唯一。先占掉不被重铺的那些，插件档案再按清单里的短名让号。
	const handles = new Set(
		profiles
			.filter((_profile, index) => !claimed.has(index))
			.map((profile) => normalizeMentionHandle(profile.mentionHandle)),
	);

	for (const preset of presets) {
		const index = claims.get(preset) ?? -1;
		const existing = index >= 0 ? profiles[index] : undefined;
		const next = presetAgentProfile(preset, existing, handles, now);
		if (!existing) {
			profiles.push(next);
			installedIds.push(next.id);
			changed = true;
			continue;
		}
		if (sameResource(existing, next)) continue;
		profiles[index] = next;
		changed = true;
	}
	return changed ? { profiles, installedIds } : undefined;
}

/**
 * 找到这份预设对应的既有档案，按可信度从高到低：规范 id、同一提供方盖过戳的档案、宿主年代
 * 留下的历史 blueprint 档案。
 *
 * 认领而不是新铺一份，是为了保住档案 id：会话里的绑定都挂在它上面，换 id 等于把这些引用全部作废。
 *
 * 没盖提供方戳、blueprint 又是现行 id 的档案是**用户基于这个人设自建的**，永远不认领：
 * 认领会把它整份改写成预设，用户起的名字、@handle 和能力一并丢掉，而它原本那份 @handle
 * 还会和真正的预设档案撞号，让整份档案库读不出来。
 */
function findPresetProfile(
	profiles: readonly AgentProfile[],
	preset: PluginAgentPreset,
	taken: ReadonlySet<number>,
): number {
	const canonicalId = pluginAgentProfileId(preset.pluginId, preset.agentId);
	const candidates = [
		(profile: AgentProfile) => profile.id === canonicalId,
		(profile: AgentProfile) =>
			profile.source?.kind === "plugin" &&
			profile.source.pluginId === preset.pluginId &&
			(profile.blueprintId === preset.blueprint.id || preset.legacyBlueprintIds.includes(profile.blueprintId)),
		(profile: AgentProfile) =>
			profile.source === undefined && preset.legacyBlueprintIds.includes(profile.blueprintId),
	];
	for (const matches of candidates) {
		const index = profiles.findIndex((profile, position) => !taken.has(position) && matches(profile));
		if (index >= 0) return index;
	}
	return -1;
}

/**
 * 按清单造出这份档案此刻应有的样子。
 *
 * 除 id 外一切以清单为准：名字、说明、能力都不保留用户的改动——这些档案由提供方 1:1 维护，
 * 保留一半的用户改动只会让「同一个插件在两台机器上长得不一样」。
 *
 * 两处刻意留空：`avatar` 与 `systemPrompt`。它们的真值在 blueprint 上，落进档案等于把某一版
 * 的图和提示词钉死在存量用户那里。
 */
function presetAgentProfile(
	preset: PluginAgentPreset,
	current: AgentProfile | undefined,
	handles: Set<string>,
	now: number,
): AgentProfile {
	return {
		id: current?.id ?? pluginAgentProfileId(preset.pluginId, preset.agentId),
		revision: current ? current.revision + 1 : 1,
		name: preset.profileName,
		description: preset.profileDescription,
		mentionHandle: allocateMentionHandle(preset.mentionHandle, handles),
		blueprintId: preset.blueprint.id,
		abilities: {
			selectionMode: preset.blueprint.defaultAbilities.selectionMode ?? "all",
			skills: [...preset.blueprint.defaultAbilities.skills],
			mcpServers: [...preset.blueprint.defaultAbilities.mcpServers],
			plugins: [...preset.blueprint.defaultAbilities.plugins],
		},
		source: { kind: "plugin", pluginId: preset.pluginId, ...preset.profileTextKeys },
		createdAt: current?.createdAt ?? now,
		updatedAt: now,
	};
}

/** 只比内容，不比 `revision` / `updatedAt`：同步是幂等的，没改出东西就不该让版本号往前走。 */
export function sameResource<T extends { readonly revision: number; readonly updatedAt: number }>(
	current: T,
	next: T,
): boolean {
	const { revision: _r, updatedAt: _u, ...left } = current;
	const { revision: _nr, updatedAt: _nu, ...right } = next;
	return stableStringify(left) === stableStringify(right);
}

/** 键序无关的序列化：两份内容相同、写入顺序不同的对象必须比成相等。 */
function stableStringify(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
	if (value && typeof value === "object") {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, item]) => item !== undefined)
			.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
		return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
	}
	return JSON.stringify(value) ?? "null";
}

/** 占一个没人用的 @handle：首选被占时依次加 `-2`、`-3`…… */
export function allocateMentionHandle(preferred: string, taken: Set<string>): string {
	const base = normalizeMentionHandle(preferred) || "agent";
	if (!taken.has(base)) {
		taken.add(base);
		return base;
	}
	for (let suffix = 2; suffix < 100; suffix += 1) {
		const candidate = `${base}-${suffix}`;
		if (!taken.has(candidate)) {
			taken.add(candidate);
			return candidate;
		}
	}
	const fallback = `${base}-${Math.random().toString(36).slice(2, 8)}`;
	taken.add(fallback);
	return fallback;
}

export function pluginAgentProfileId(pluginId: string, agentId: string): string {
	return deterministicPresetId("agent-profile", `${pluginId}:${agentId}`);
}

/**
 * 由插件与预设 id 推导出稳定的资源 id。
 *
 * 必须是确定性的：插件卸载重装、换版本，铺出来的都得是同一份档案，否则用户会收到一堆
 * 重复的智能体。形状取 UUID 是为了和用户自建的资源长得一样。
 */
export function deterministicPresetId(namespace: string, value: string): string {
	const digest = createHash("sha256").update(`vetta:plugin-preset:${namespace}:${value}`, "utf8").digest("hex");
	return [
		digest.slice(0, 8),
		digest.slice(8, 12),
		digest.slice(12, 16),
		digest.slice(16, 20),
		digest.slice(20, 32),
	].join("-");
}
