import { describe, expect, it, vi } from "vitest";

const warnings: unknown[][] = [];

vi.mock("../logger.js", () => ({
	getAppLogger: () => ({
		warn: (...args: unknown[]) => warnings.push(args),
		info: () => undefined,
		debug: () => undefined,
		error: () => undefined,
	}),
}));

vi.mock("../config/desktop-config-store.js", () => ({
	readDesktopConfig: async () => ({ experimental: { agentSkills: true } }),
}));

vi.mock("../plugins/plugin-catalog.js", () => ({
	listPlugins: () => [],
	pluginAgentContributionService: { buildRuntimeConfig: () => undefined },
}));

vi.mock("../builtin-skills.js", () => ({
	builtinSkillText: () => undefined,
	getBuiltinSkillPaths: () => [],
	isBuiltinSkillFile: () => false,
	readBuiltinSkillsManifest: () => ({}),
}));

vi.mock("../agent-runtime/resource-runtime.js", () => ({
	createDesktopSkillResourceRuntime: () => ({
		reload: async () => undefined,
		getSkills: () => ({
			skills: [
				{
					name: "remote-deploy",
					description: "Deploy on remote host",
					filePath: "/opt/vetta/.agents/skills/remote-deploy/SKILL.md",
					baseDir: "/opt/vetta/.agents/skills/remote-deploy",
					source: "agents-project",
					provenance: { kind: "native", scope: "agents-project" },
					disableModelInvocation: false,
					content: "---\nname: remote-deploy\ndescription: Deploy on remote host\n---\n",
				},
			],
			diagnostics: [],
		}),
	}),
}));

const { SkillService } = await import("./skill-service.js");

describe("SkillService 远程项目技能列表", () => {
	it("不对远程项目技能调用本机图标读取，避免把远端路径当本机路径报 ENOENT", async () => {
		warnings.length = 0;
		const service = new SkillService();
		const listed = await service.list("ssh://remote-host/opt/vetta");

		expect(listed).toEqual([
			expect.objectContaining({
				name: "remote-deploy",
				description: "Deploy on remote host",
				source: "agents-project",
			}),
		]);
		expect(listed[0]?.icon).toBeUndefined();
		expect(warnings).toEqual([]);
	});
});
