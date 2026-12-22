import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadSkillsFromDir } from "@vetta/coding-agent/resources";
import { createNodeResourceAccess } from "@vetta/runtime-node/host";
import { describe, expect, it } from "vitest";

const presetsDir = resolve(__dirname, "../../../../../packages/skill-presets");
const localesDir = resolve(__dirname, "../../shared/i18n/locales");

function readJson(path: string): Record<string, unknown> {
	return JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
}

describe("built-in swarm skill", () => {
	it("ships as an explicit-only swarm skill registered in the built-in manifest", async () => {
		const { skills, diagnostics } = await loadSkillsFromDir({
			resourceAccess: createNodeResourceAccess(),
			dir: join(presetsDir, "swarm"),
			source: "builtin",
		});

		expect(diagnostics).toEqual([]);
		expect(skills).toHaveLength(1);
		expect(skills[0]).toMatchObject({ name: "swarm", disableModelInvocation: true, swarm: { color: 0 } });
		expect(readJson(join(presetsDir, "skills-manifest.json")).swarm).toMatchObject({
			name: "swarm",
			source: "builtin",
			enabled: true,
			alias: "蜂巢",
		});
	});

	it("shows as Swarm / 蜂巢 in the app", () => {
		const names = ["en", "zh"].map(
			(language) =>
				(readJson(join(localesDir, language, "skills.json")).builtin as Record<string, { name: string }>).swarm
					?.name,
		);

		expect(names).toEqual(["Swarm", "蜂巢"]);
	});

	it("keeps the playbook generic: no external agent is named", () => {
		const body = readFileSync(join(presetsDir, "swarm", "SKILL.md"), "utf-8").toLowerCase();

		for (const name of ["claude", "codex", "gemini", "cursor", "copilot", "aider", "opencode"]) {
			expect(body).not.toContain(name);
		}
	});
});
