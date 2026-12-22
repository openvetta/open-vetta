/**
 * 蜂巢技能标记（docs/swarm/swarm-skills.md）：frontmatter `metadata["vetta-swarm"]` 存在即蜂巢技能，
 * 值是工蜂色板序号（字符串 "0"～"15"）。缺失或非法时按技能名稳定取色，不报错。
 */
export const SWARM_SKILL_METADATA_KEY = "vetta-swarm";
/** 与工蜂色板（theme-ui `pixel-bee-sprites.json` 的 `palette`）等长。 */
export const SWARM_SKILL_COLOR_COUNT = 16;

export interface SwarmSkillMarker {
	/** 工蜂色板序号，0～15。 */
	readonly color: number;
}

/** 合法序号返回数字；其余（缺失、越界、非整数）返回 undefined。 */
export function parseSwarmSkillColor(raw: unknown): number | undefined {
	const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : undefined;
	if (text === undefined || !/^(?:\d|1[0-5])$/.test(text)) return undefined;
	return Number(text);
}

/** 按技能名稳定取色（FNV-1a），同名在任何机器上都得到同一个颜色。 */
export function swarmSkillColorForName(name: string): number {
	let hash = 0x811c9dc5;
	for (const char of name) {
		hash ^= char.codePointAt(0) ?? 0;
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash % SWARM_SKILL_COLOR_COUNT;
}

export function resolveSwarmSkillColor(name: string, raw: unknown): number {
	return parseSwarmSkillColor(raw) ?? swarmSkillColorForName(name);
}

/** 读 frontmatter 的 metadata；没有标记时返回 undefined。 */
export function readSwarmSkillMarker(name: string, metadata: unknown): SwarmSkillMarker | undefined {
	if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) return undefined;
	if (!Object.hasOwn(metadata, SWARM_SKILL_METADATA_KEY)) return undefined;
	const raw = (metadata as Record<string, unknown>)[SWARM_SKILL_METADATA_KEY];
	return { color: resolveSwarmSkillColor(name, raw) };
}
