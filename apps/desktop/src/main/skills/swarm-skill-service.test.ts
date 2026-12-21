import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const root = mkdtempSync(join(tmpdir(), "vetta-swarm-skills-"));
const home = join(root, "home");
const builtinDir = join(root, "system-skills");
vi.stubEnv("VETTA_HOME", home);

vi.mock("electron", () => ({ BrowserWindow: { getAllWindows: () => [] } }));
vi.mock("../logger.js", () => ({
	getAppLogger: () => ({
		warn: () => undefined,
		info: () => undefined,
		debug: () => undefined,
		error: () => undefined,
	}),
}));
vi.mock("../config/desktop-config-store.js", () => ({
	readDesktopConfig: async () => ({ experimental: { agentSkills: false } }),
}));
vi.mock("../plugins/plugin-catalog.js", () => ({
	listPlugins: () => [],
	pluginAgentContributionService: { buildRuntimeConfig: () => undefined },
}));
vi.mock("../builtin-skills.js", () => ({
	builtinSkillText: (_name: string, _field: string, fallback?: string) => fallback,
	getBuiltinSkillsDir: () => builtinDir,
	getBuiltinSkillPaths: () => [join(builtinDir, "swarm")],
	isBuiltinSkillFile: (filePath: string) => filePath.startsWith(builtinDir),
	readBuiltinSkillsManifest: () => ({
		swarm: { name: "swarm", version: "1.0.0", source: "builtin", enabled: true, type: "skill", alias: "蜂巢" },
	}),
}));
// 技能发现走真实的 coding-agent 加载器，只是把扫描范围限定在临时用户目录与内置目录。
vi.mock("../agent-runtime/resource-runtime.js", async () => {
	const { loadSkillsFromDir } = await import("@vetta/coding-agent/resources");
	const { createNodeResourceAccess } = await import("@vetta/runtime-node/host");
	const resourceAccess = createNodeResourceAccess();
	return {
		createDesktopSkillResourceRuntime: () => {
			let skills: Awaited<ReturnType<typeof loadSkillsFromDir>>["skills"] = [];
			return {
				reload: async () => {
					const user = await loadSkillsFromDir({ resourceAccess, dir: join(home, "skills"), source: "user" });
					const builtin = await loadSkillsFromDir({ resourceAccess, dir: builtinDir, source: "builtin" });
					skills = [...user.skills, ...builtin.skills];
				},
				getSkills: () => ({ skills, diagnostics: [] }),
			};
		},
	};
});

const service = await import("./swarm-skill-service.js");
const { getDesktopSkillService, readSkillsManifest, registerCustomSkill } = await import("./skill-service.js");

function skillFile(name: string): string {
	return join(home, "skills", name, "SKILL.md");
}

function writeUserSkill(name: string, content: string): void {
	mkdirSync(join(home, "skills", name), { recursive: true });
	writeFileSync(skillFile(name), content);
}

beforeEach(() => {
	rmSync(home, { recursive: true, force: true });
	rmSync(builtinDir, { recursive: true, force: true });
	mkdirSync(join(builtinDir, "swarm"), { recursive: true });
	writeFileSync(
		join(builtinDir, "swarm", "SKILL.md"),
		'---\nname: swarm\ndescription: Use the swarm\ndisable-model-invocation: true\nmetadata:\n  vetta-swarm: "0"\n---\n\nPlaybook.\n',
	);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
	vi.unstubAllEnvs();
});

describe("swarm skill service", () => {
	it("creates a swarm skill the skill list marks with its bee color", async () => {
		const created = await service.createSwarmSkill({
			name: "parallel-research",
			description: "Read-only workers research in parallel",
			color: 5,
			body: "Split the question.\n\nVerify before merging.",
		});

		expect(readFileSync(skillFile("parallel-research"), "utf-8")).toBe(
			[
				"---",
				"name: parallel-research",
				"description: Read-only workers research in parallel",
				"disable-model-invocation: true",
				"metadata:",
				'  vetta-swarm: "5"',
				"---",
				"",
				"Split the question.",
				"",
				"Verify before merging.",
				"",
			].join("\n"),
		);
		expect(created).toMatchObject({ name: "parallel-research", color: 5, builtin: false });
		expect(readSkillsManifest()["parallel-research"]).toMatchObject({
			source: "custom",
			description: "Read-only workers research in parallel",
		});
		const listed = await getDesktopSkillService().list();
		expect(listed.find((skill) => skill.name === "parallel-research")?.swarm).toEqual({ color: 5 });
	});

	it("picks a stable palette color when none is given, and the approval preview shows the same file", async () => {
		const draft = { name: "relay", description: "Relay", body: "Go." };
		const preview = await service.previewSwarmSkillWrite({ operation: "create", ...draft });
		const created = await service.createSwarmSkill(draft);

		expect(preview).toEqual({
			name: "relay",
			before: null,
			after: readFileSync(skillFile("relay"), "utf-8"),
			color: created.color,
		});
		expect((await service.readSwarmSkill("relay"))?.color).toBe(created.color);
		expect(readFileSync(skillFile("relay"), "utf-8")).toContain(`vetta-swarm: "${created.color}"`);
	});

	it("refuses to overwrite an existing skill or the built-in swarm", async () => {
		writeUserSkill("review", "---\nname: review\ndescription: Review code\n---\n\nOriginal.\n");

		await expect(
			service.createSwarmSkill({ name: "review", description: "Other", body: "Replaced." }),
		).rejects.toThrow("[SWARM_SKILL_EXISTS]");
		await expect(service.createSwarmSkill({ name: "swarm", description: "Mine", body: "Mine." })).rejects.toThrow(
			"[SWARM_SKILL_EXISTS]",
		);
		expect(readFileSync(skillFile("review"), "utf-8")).toContain("Original.");
	});

	it("keeps the built-in swarm read-only", async () => {
		expect(await service.readSwarmSkill("swarm")).toMatchObject({
			name: "swarm",
			displayName: "蜂巢",
			builtin: true,
			body: "Playbook.",
		});
		await expect(service.updateSwarmSkill("swarm", { body: "Changed." })).rejects.toThrow("[SWARM_SKILL_READONLY]");
		await expect(service.deleteSwarmSkill("swarm")).rejects.toThrow("[SWARM_SKILL_READONLY]");
		expect(readFileSync(join(builtinDir, "swarm", "SKILL.md"), "utf-8")).toContain("Playbook.");
	});

	it("updates only the given fields, keeps other frontmatter, and re-forces explicit-only invocation", async () => {
		writeUserSkill(
			"relay",
			'---\nname: relay\nalias: 接力\ndescription: Relay\ndisable-model-invocation: false\nmetadata:\n  author: me\n  vetta-swarm: "2"\n---\n\nOld body.\n',
		);

		const preview = await service.previewSwarmSkillWrite({ operation: "update", name: "relay", body: "New body." });
		await service.updateSwarmSkill("relay", { body: "New body." });

		const written = readFileSync(skillFile("relay"), "utf-8");
		expect(preview).toEqual({
			name: "relay",
			before: expect.stringContaining("Old body."),
			after: written,
			color: 2,
		});
		expect(written).toBe(
			[
				"---",
				"name: relay",
				"alias: 接力",
				"description: Relay",
				"disable-model-invocation: true",
				"metadata:",
				"  author: me",
				'  vetta-swarm: "2"',
				"---",
				"",
				"New body.",
				"",
			].join("\n"),
		);
	});

	it("only updates and deletes skills that carry the swarm marker", async () => {
		writeUserSkill("review", "---\nname: review\ndescription: Review code\n---\n\nReview.\n");

		await expect(service.updateSwarmSkill("review", { body: "x" })).rejects.toThrow("[SWARM_SKILL_NOT_FOUND]");
		await expect(service.deleteSwarmSkill("review")).rejects.toThrow("[SWARM_SKILL_NOT_FOUND]");
		await expect(service.deleteSwarmSkill("missing")).rejects.toThrow("[SWARM_SKILL_NOT_FOUND]");
		expect(existsSync(skillFile("review"))).toBe(true);
	});

	it("deletes a user swarm skill and reports its name and description", async () => {
		await service.createSwarmSkill({ name: "relay", description: "Relay", color: 1, body: "Go." });

		expect(await service.deleteSwarmSkill("relay")).toEqual({ name: "relay", description: "Relay" });
		expect(existsSync(join(home, "skills", "relay"))).toBe(false);
		expect(readSkillsManifest().relay).toBeUndefined();
	});

	it("turns a swarm skill back into a regular skill the model may pick", async () => {
		await service.createSwarmSkill({ name: "relay", description: "Relay", color: 1, body: "Go." });

		await service.convertSwarmSkillToRegular("relay");

		expect(readFileSync(skillFile("relay"), "utf-8")).toBe("---\nname: relay\ndescription: Relay\n---\n\nGo.\n");
		expect(await service.readSwarmSkill("relay")).toBeNull();
	});

	it("makes the user's regular skill a swarm skill, keeping its frontmatter and body", async () => {
		writeUserSkill("review", "---\nname: review\nalias: 审查\ndescription: Review code\n---\n\nReview carefully.\n");

		await service.convertRegularSkillToSwarm("review");

		const color = (await service.readSwarmSkill("review"))?.color;
		expect(readFileSync(skillFile("review"), "utf-8")).toBe(
			[
				"---",
				"name: review",
				"alias: 审查",
				"description: Review code",
				"disable-model-invocation: true",
				"metadata:",
				`  vetta-swarm: "${color}"`,
				"---",
				"",
				"Review carefully.",
				"",
			].join("\n"),
		);
		const listed = await getDesktopSkillService().list();
		expect(listed.find((skill) => skill.name === "review")?.swarm).toEqual({ color });
	});

	it("does not make built-in or marketplace skills swarm skills", async () => {
		writeUserSkill("pdf", "---\nname: pdf\ndescription: PDF\n---\n\nRead PDFs.\n");
		mkdirSync(home, { recursive: true });
		writeFileSync(
			join(home, "skills-manifest.json"),
			JSON.stringify({ pdf: { name: "pdf", version: "1.0.0", installedAt: "", source: "market", enabled: true } }),
		);

		await expect(service.convertRegularSkillToSwarm("pdf")).rejects.toThrow("[SWARM_SKILL_READONLY]");
		await expect(service.convertRegularSkillToSwarm("swarm")).rejects.toThrow("[SWARM_SKILL_READONLY]");
		expect(readFileSync(skillFile("pdf"), "utf-8")).toBe("---\nname: pdf\ndescription: PDF\n---\n\nRead PDFs.\n");
	});

	it("rejects invalid names, colors, and empty bodies without writing", async () => {
		await expect(service.createSwarmSkill({ name: "Bad Name", description: "x", body: "x" })).rejects.toThrow(
			"[SWARM_SKILL_INVALID]",
		);
		await expect(service.createSwarmSkill({ name: "relay", description: "x", color: 16, body: "x" })).rejects.toThrow(
			"[SWARM_SKILL_INVALID]",
		);
		await expect(service.createSwarmSkill({ name: "relay", description: "x", body: "  " })).rejects.toThrow(
			"[SWARM_SKILL_INVALID]",
		);
		expect(existsSync(join(home, "skills", "relay"))).toBe(false);
	});
});

describe("registerCustomSkill", () => {
	it("records an unregistered skill in the user directory as the user's own, once", async () => {
		writeUserSkill("team-dev", "---\nname: team-dev\ndescription: Dev Team\n---\n\nRun it.\n");

		expect(registerCustomSkill({ name: "team-dev", description: "Dev Team", alias: "开发团队" })).toBe(true);
		getDesktopSkillService().setEnabled("team-dev", false);

		expect(registerCustomSkill({ name: "team-dev", description: "Changed" })).toBe(false);
		expect(readSkillsManifest()["team-dev"]).toMatchObject({
			source: "custom",
			enabled: false,
			alias: "开发团队",
			description: "Dev Team",
		});
	});
});
