import type { RegisteredNewSessionContext } from "@shared/store/plugin-atoms";

export interface ActiveNewSessionContext {
	readonly contribution: RegisteredNewSessionContext;
	/** 命中的本插件能力，交给 render 的上下文用。 */
	readonly mentionedSkills: readonly string[];
	readonly mentionedMcpServers: readonly string[];
}

export interface ResolveNewSessionContextsInput {
	readonly contributions: readonly RegisteredNewSessionContext[];
	/** 输入框里提到的 skill 名。 */
	readonly mentionedSkills?: readonly string[];
	readonly mentionedMcpServers?: readonly string[];
}

/**
 * 裁决哪些插件贡献该出现在新会话上下文区，以及以什么顺序出现。
 *
 * 裁决权在宿主而不是插件：插件若能自行决定上屏，就得把用户逐键输入的内容推给每一个注册
 * 了本槽位的插件。声明式条件让插件只在自己相关时才被唤醒，也让 tab 顺序可预期。
 */
export function resolveNewSessionContexts(input: ResolveNewSessionContextsInput): readonly ActiveNewSessionContext[] {
	const active: ActiveNewSessionContext[] = [];

	for (const contribution of input.contributions) {
		const mentionedSkills = intersect(contribution.activateWhen.skills, input.mentionedSkills);
		const mentionedMcpServers = intersect(contribution.activateWhen.mcpServers, input.mentionedMcpServers);
		if (mentionedSkills.length === 0 && mentionedMcpServers.length === 0) continue;
		active.push({ contribution, mentionedSkills, mentionedMcpServers });
	}

	return active.sort(compareActivations);
}

function intersect(declared: readonly string[] | undefined, mentioned: readonly string[] | undefined): string[] {
	if (!declared || declared.length === 0 || !mentioned || mentioned.length === 0) return [];
	const wanted = new Set(declared);
	return [...new Set(mentioned.filter((name) => wanted.has(name)))];
}

function compareActivations(left: ActiveNewSessionContext, right: ActiveNewSessionContext): number {
	// 按插件 id 稳定排序，再按贡献注册顺序——同一插件的多个 tab 保持相邻。
	const byPlugin = left.contribution.pluginId.localeCompare(right.contribution.pluginId);
	return byPlugin !== 0 ? byPlugin : left.contribution.order - right.contribution.order;
}
