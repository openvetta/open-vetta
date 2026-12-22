import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { swarmSkillColorForName } from "@vetta/coding-agent/resources";
import { afterEach, describe, expect, it } from "vitest";
import { parseSkillFile, renderRegularSkill } from "../skills/swarm-skill-document.js";
import { writeAgentTeamRetirementReport } from "./agent-team-retirement-report.js";
import { agentTeamRetirementPaths } from "./legacy-agent-team-sources.js";
import { markRetiredTeamSkillsAsSwarm } from "./team-skill-swarm-marking.js";

const roots: string[] = [];

afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** A Team skill as an earlier build wrote it: the Team marker, but no swarm marker yet. */
function earlierTeamSkill(name: string, teamId: string): string {
	return [
		"---",
		`name: ${name}`,
		'alias: "Dev Team"',
		'description: "Run the \\"Dev Team\\" team as a swarm. Ship fixes."',
		`converted-from-agent-team: "${teamId}"`,
		"---",
		"",
		"# Dev Team",
		"",
		"You take the lead role, @lead. Do not spawn a worker for it.",
		"",
	].join("\n");
}

async function home(skills: Record<string, string>, reported: readonly string[]) {
	const root = await mkdtemp(join(tmpdir(), "vetta-team-skill-marking-"));
	roots.push(root);
	const vettaHome = join(root, ".vetta");
	const paths = agentTeamRetirementPaths(vettaHome);
	for (const [name, content] of Object.entries(skills)) {
		await mkdir(join(paths.skillsRoot, name), { recursive: true });
		await writeFile(join(paths.skillsRoot, name, "SKILL.md"), content);
	}
	await writeAgentTeamRetirementReport(paths.archiveRoot, {
		schemaVersion: 1,
		completedAt: 1,
		convertedTeams: reported.length,
		convertedConversations: 0,
		skills: reported,
		archivePath: paths.archiveRoot,
		noticePending: false,
	});
	const read = (name: string) => readFile(join(paths.skillsRoot, name, "SKILL.md"), "utf8");
	return { vettaHome, paths, read };
}

describe("markRetiredTeamSkillsAsSwarm", () => {
	it("turns each Team skill the retirement wrote into a swarm skill only the user can start, body untouched", async () => {
		const original = earlierTeamSkill("team-dev", "team-1");
		const { vettaHome, read } = await home({ "team-dev": original }, ["team-dev"]);

		await expect(markRetiredTeamSkillsAsSwarm(vettaHome)).resolves.toEqual(["team-dev"]);

		const marked = parseSkillFile(await read("team-dev"), "team-dev");
		expect(marked.swarmColor).toBe(swarmSkillColorForName("team-dev"));
		expect(marked.frontmatter).toMatchObject({
			name: "team-dev",
			alias: "Dev Team",
			"converted-from-agent-team": "team-1",
			"disable-model-invocation": true,
		});
		expect(marked.body).toBe(parseSkillFile(original, "team-dev").body);
	});

	it("leaves the user's own skills alone, even one named like a Team skill", async () => {
		const own = "---\nname: team-notes\ndescription: my notes\n---\n\nMine.\n";
		const replaced = "---\nname: team-dev\ndescription: rewritten by me\n---\n\nMine now.\n";
		const { vettaHome, read } = await home({ "team-notes": own, "team-dev": replaced }, ["team-dev"]);

		await expect(markRetiredTeamSkillsAsSwarm(vettaHome)).resolves.toEqual([]);

		expect(await read("team-notes")).toBe(own);
		expect(await read("team-dev")).toBe(replaced);
	});

	it("does not bring back a Team skill the user deleted", async () => {
		const { vettaHome, paths } = await home({}, ["team-dev"]);

		await expect(markRetiredTeamSkillsAsSwarm(vettaHome)).resolves.toEqual([]);

		await expect(stat(join(paths.skillsRoot, "team-dev"))).rejects.toThrow();
	});

	it("keeps a color the user already picked", async () => {
		const picked = earlierTeamSkill("team-dev", "team-1").replace(
			'converted-from-agent-team: "team-1"\n',
			'converted-from-agent-team: "team-1"\ndisable-model-invocation: true\nmetadata:\n  vetta-swarm: "3"\n',
		);
		const { vettaHome, read } = await home({ "team-dev": picked }, ["team-dev"]);

		await markRetiredTeamSkillsAsSwarm(vettaHome);

		expect(await read("team-dev")).toBe(picked);
	});

	it("runs once: a Team skill the user turns back into a regular skill stays regular", async () => {
		const { vettaHome, read, paths } = await home({ "team-dev": earlierTeamSkill("team-dev", "team-1") }, [
			"team-dev",
		]);
		await markRetiredTeamSkillsAsSwarm(vettaHome);
		// What the abilities page's "Convert to regular skill" writes.
		const regular = renderRegularSkill(parseSkillFile(await read("team-dev"), "team-dev"));
		await writeFile(join(paths.skillsRoot, "team-dev", "SKILL.md"), regular);

		await expect(markRetiredTeamSkillsAsSwarm(vettaHome)).resolves.toEqual([]);

		expect(await read("team-dev")).toBe(regular);
		expect(parseSkillFile(regular, "team-dev").swarmColor).toBeUndefined();
	});

	it("does nothing on an install that never retired a Team", async () => {
		const root = await mkdtemp(join(tmpdir(), "vetta-team-skill-marking-empty-"));
		roots.push(root);

		await expect(markRetiredTeamSkillsAsSwarm(join(root, ".vetta"))).resolves.toEqual([]);

		await expect(stat(join(root, ".vetta"))).rejects.toThrow();
	});
});
