import type { AgentProfile } from "@/shared/agent-profiles";

/** 测试用的一份档案库：几位插件预设的角色，id 与名字一一对应。 */
export function agentProfileFixture(): readonly AgentProfile[] {
	return ["Master", "Researcher", "Developer", "Auditor"].map((name) => {
		const id = name.toLowerCase();
		return {
			id,
			revision: 1,
			name,
			description: `${name} of the preset library`,
			mentionHandle: id,
			blueprintId: `plugin:preset-agent:${id}`,
			abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
			createdAt: 0,
			updatedAt: 0,
		};
	});
}
