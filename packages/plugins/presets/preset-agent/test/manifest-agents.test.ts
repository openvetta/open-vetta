import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface Manifest {
	readonly id: string;
	readonly permissions?: string[];
	readonly agent?: {
		readonly agents?: {
			id: string;
			name: string;
			description?: string;
			avatar?: string;
			systemPromptPath?: string;
			legacyIds?: string[];
		}[];
		readonly teams?: unknown;
		readonly skillPaths?: string[];
		readonly skillPresentation?: { skills?: Record<string, { displayName?: string }> };
	};
}

async function readManifest(): Promise<Manifest> {
	return JSON.parse(await readFile(resolve(import.meta.dirname, "../plugin.json"), "utf8")) as Manifest;
}

async function readLocale(locale: string): Promise<Record<string, string>> {
	return JSON.parse(await readFile(resolve(import.meta.dirname, `../locales/${locale}.json`), "utf8")) as Record<
		string,
		string
	>;
}

describe("Preset agent manifest", () => {
	it("contributes the five host personas and asks only to ship its skills", async () => {
		const manifest = await readManifest();
		expect(manifest.id).toBe("preset-agent");
		expect(manifest.agent?.agents?.map((agent) => agent.id)).toEqual([
			"master",
			"developer",
			"researcher",
			"auditor",
			"business",
		]);
		// 人设加两个协作技能：除了发布技能，拿到任何权限都说明有别的东西混了进来。
		expect(manifest.permissions).toEqual(["agent.skills.control"]);
	});

	it("ships a readable prompt and avatar for every agent", async () => {
		const manifest = await readManifest();
		for (const agent of manifest.agent?.agents ?? []) {
			expect(agent.systemPromptPath).toBeDefined();
			const prompt = await readFile(resolve(import.meta.dirname, "..", agent.systemPromptPath!), "utf8");
			expect(prompt.trim().length).toBeGreaterThan(0);
			expect(agent.avatar).toBeDefined();
			expect((await readFile(resolve(import.meta.dirname, "..", agent.avatar!))).byteLength).toBeGreaterThan(0);
		}
	});

	it("ships the former teams as skills instead of team presets", async () => {
		const manifest = await readManifest();
		// Agent Team 已退役（ADR-0184）：组队方式写在技能里，由蜂群执行。
		expect(manifest.agent?.teams).toBeUndefined();
		expect(manifest.agent?.skillPaths).toEqual(["agent/skills/dev-team", "agent/skills/planning-team"]);
		for (const skillPath of manifest.agent?.skillPaths ?? []) {
			const name = skillPath.split("/").at(-1)!;
			const skill = await readFile(resolve(import.meta.dirname, "..", skillPath, "SKILL.md"), "utf8");
			// 技能名必须与目录名一致，否则宿主不加载。
			expect(skill).toMatch(new RegExp(`^---\\nname: ${name}\\ndescription: "[^"]+"\\n---\\n`));
			expect(manifest.agent?.skillPresentation?.skills?.[name]?.displayName).toBeDefined();
		}
	});

	it("keeps the personas free of the retired team tools", async () => {
		const manifest = await readManifest();
		for (const agent of manifest.agent?.agents ?? []) {
			const prompt = await readFile(resolve(import.meta.dirname, "..", agent.systemPromptPath!), "utf8");
			expect(prompt).not.toMatch(/\bteam_[a-z_]+|agent team/i);
		}
	});

	it("claims the ids the host used to ship, so existing profiles are upgraded in place", async () => {
		const manifest = await readManifest();
		const legacyIds = (manifest.agent?.agents ?? []).flatMap((agent) => agent.legacyIds ?? []);
		expect(legacyIds).toEqual(
			expect.arrayContaining(["master", "leader", "executor", "builder", "researcher", "auditor", "reviewer"]),
		);
		// 一个历史 id 只能由一个智能体接管，否则回填认领哪一份就成了顺序问题。
		expect(new Set(legacyIds).size).toBe(legacyIds.length);
	});

	it("resolves every %key% placeholder in both locales", async () => {
		const manifest = await readManifest();
		const placeholders = [
			...(manifest.agent?.agents ?? []).flatMap((agent) => [agent.name, agent.description ?? ""]),
			...Object.values(manifest.agent?.skillPresentation?.skills ?? {}).map((skill) => skill.displayName ?? ""),
		];
		for (const locale of ["zh", "en"]) {
			const messages = await readLocale(locale);
			for (const raw of placeholders) {
				const key = /^%([^%]+)%$/.exec(raw)?.[1];
				expect(key, `${raw} must be a locale placeholder`).toBeDefined();
				expect(messages[key!], `${key} missing in ${locale}`).toBeTruthy();
			}
		}
	});
});
