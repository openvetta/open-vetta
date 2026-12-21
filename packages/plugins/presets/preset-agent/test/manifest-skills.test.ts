import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface Manifest {
	readonly id: string;
	readonly version: string;
	readonly permissions?: string[];
	readonly agent?: {
		readonly agents?: unknown;
		readonly teams?: unknown;
		readonly skillPaths?: string[];
		readonly skillPresentation?: { skills?: Record<string, { displayName?: string }> };
	};
}

async function readJson<T>(file: string): Promise<T> {
	return JSON.parse(await readFile(resolve(import.meta.dirname, "..", file), "utf8")) as T;
}

describe("Collaboration skills manifest", () => {
	it("ships only the two collaboration skills and asks only to publish them", async () => {
		const manifest = await readJson<Manifest>("plugin.json");
		expect(manifest.id).toBe("preset-agent");
		// Agent profiles and Agent Team are retired (ADR-0184, ADR-0186): roles live in the skills.
		expect(manifest.agent?.agents).toBeUndefined();
		expect(manifest.agent?.teams).toBeUndefined();
		expect(manifest.agent?.skillPaths).toEqual(["agent/skills/dev-team", "agent/skills/planning-team"]);
		expect(manifest.permissions).toEqual(["agent.skills.control"]);
		const ability = await readJson<{ slug: string; version: string }>("ability.json");
		expect({ slug: ability.slug, version: ability.version }).toEqual({ slug: manifest.id, version: manifest.version });
	});

	it("writes each skill so a worker's role comes from the brief, not from a preset agent", async () => {
		const manifest = await readJson<Manifest>("plugin.json");
		for (const skillPath of manifest.agent?.skillPaths ?? []) {
			const name = skillPath.split("/").at(-1)!;
			const skill = await readFile(resolve(import.meta.dirname, "..", skillPath, "SKILL.md"), "utf8");
			// 技能名必须与目录名一致，否则宿主不加载。
			expect(skill).toMatch(new RegExp(`^---\\nname: ${name}\\ndescription: "[^"]+"\\n---\\n`));
			expect(skill).not.toMatch(/preset agent|agentProfile/i);
			expect(skill).toContain("into its brief");
		}
	});

	it("resolves every %key% placeholder in both locales", async () => {
		const manifest = await readJson<Manifest>("plugin.json");
		const placeholders = Object.values(manifest.agent?.skillPresentation?.skills ?? {}).map(
			(skill) => skill.displayName ?? "",
		);
		expect(placeholders).toHaveLength(2);
		for (const locale of ["zh", "en"]) {
			const messages = await readJson<Record<string, string>>(`locales/${locale}.json`);
			for (const raw of placeholders) {
				const key = /^%([^%]+)%$/.exec(raw)?.[1];
				expect(key, `${raw} must be a locale placeholder`).toBeDefined();
				expect(messages[key!], `${key} missing in ${locale}`).toBeTruthy();
			}
		}
	});
});
