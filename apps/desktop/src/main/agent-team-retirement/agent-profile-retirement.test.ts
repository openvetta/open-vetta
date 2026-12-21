import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ScheduledTask } from "../../shared/automation.js";
import {
	agentProfileRetirementPaths,
	type MutateScheduledTasks,
	retireAgentProfiles,
} from "./agent-profile-retirement.js";
import { takeAgentProfileRetirementNotice } from "./agent-profile-retirement-report.js";
import { retireAgentTeams } from "./agent-team-retirement.js";
import { writeLegacyAgentTeamFixture } from "./legacy-agent-team-fixture.testing.js";
import { agentTeamRetirementPaths } from "./legacy-agent-team-sources.js";

const roots: string[] = [];
const quiet = { info: () => undefined, warn: () => undefined };
const T0 = Date.UTC(2026, 10, 1);

afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function home(): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "vetta-profile-retirement-"));
	roots.push(root);
	return join(root, ".vetta");
}

const ids = {
	reviewer: "0b7c2d4e-5f61-4a8b-9c0d-1e2f3a4b5c6d",
	writer: "1c8d3e5f-6a72-4b9c-8d1e-2f3a4b5c6d7e",
	plugin: "2d9e4f6a-7b83-4cad-9e2f-3a4b5c6d7e8f",
	designer: "3eaf5a7b-8c94-4dbe-8f3a-4b5c6d7e8f9a",
};

function profile(id: string, name: string, extra: Record<string, unknown> = {}) {
	return {
		id,
		revision: 2,
		name,
		description: `${name} description.`,
		mentionHandle: name.toLowerCase().replace(/\s+/gu, "-"),
		blueprintId: "plugin:preset-agent:developer",
		abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		createdAt: T0,
		updatedAt: T0,
		...extra,
	};
}

/** A profile library as the builds with `agent-profiles/profiles.json` wrote it. */
async function writeProfileLibrary(vettaHome: string): Promise<void> {
	const paths = agentProfileRetirementPaths(vettaHome);
	await mkdir(paths.profilesRoot, { recursive: true });
	await writeFile(
		paths.profilesFile,
		JSON.stringify({
			schemaVersion: 1,
			revision: 7,
			profiles: [
				profile(ids.reviewer, "Code Reviewer", {
					systemPrompt: "You review diffs line by line and block on missing tests.",
					abilities: { selectionMode: "custom", skills: ["deslop"], mcpServers: ["github"], plugins: [] },
				}),
				// Created from the Developer preset without a prompt of its own: it ran on the preset's persona.
				profile(ids.writer, "前端写手"),
				profile(ids.plugin, "Researcher", {
					blueprintId: "plugin:preset-agent:researcher",
					source: { kind: "plugin", pluginId: "preset-agent", nameKey: "agent.researcher.name" },
				}),
				profile(ids.designer, "Designer", {
					blueprintId: "plugin:vetta-ui-design:designer",
					source: { kind: "plugin", pluginId: "vetta-ui-design" },
				}),
			],
		}),
	);
	await mkdir(paths.avatarsRoot, { recursive: true });
	await writeFile(join(paths.avatarsRoot, "reviewer.png"), "png");
}

function task(id: string, prompt: string, agentProfileId?: string): ScheduledTask {
	return {
		id,
		name: id,
		prompt,
		schedule: { kind: "interval", everyMinutes: 60 },
		runTarget: { mode: "new-session", kind: "conversation" },
		enabled: true,
		createdAt: T0,
		updatedAt: T0,
		lastRunAt: null,
		lastRunStatus: null,
		...(agentProfileId ? { agentProfileId } : {}),
	} as unknown as ScheduledTask;
}

/** The scheduler's task list, kept in memory: the storage boundary the migration writes through. */
function taskList(initial: readonly ScheduledTask[]) {
	let tasks = structuredClone([...initial]);
	const mutate: MutateScheduledTasks = async (change) => {
		const draft = structuredClone(tasks);
		const result = change(draft);
		tasks = draft;
		return result;
	};
	return { mutate, read: () => tasks as unknown as ReadonlyArray<Record<string, unknown>> };
}

const boundTasks = () => [
	task("daily-review", "Review yesterday's merges.", ids.reviewer),
	task("plugin-bound", "Collect the release notes.", ids.plugin),
	task("deleted-profile", "Summarize the inbox.", "f0000000-0000-4000-8000-000000000000"),
	task("plain", "Back up the notes."),
];

describe("retireAgentProfiles", () => {
	it("turns the user's profiles into skills and drops the ones a plugin provided", async () => {
		const vettaHome = await home();
		await writeProfileLibrary(vettaHome);
		const paths = agentProfileRetirementPaths(vettaHome);

		const report = await retireAgentProfiles({ vettaHome, mutateScheduledTasks: taskList([]).mutate, log: quiet });

		const skills = (await readdir(paths.skillsRoot)).sort();
		expect(skills).toHaveLength(2);
		expect(skills).toContain("agent-code-reviewer");
		const reviewer = await readFile(join(paths.skillsRoot, "agent-code-reviewer", "SKILL.md"), "utf8");
		expect(reviewer).toContain("name: agent-code-reviewer");
		expect(reviewer).toContain('alias: "Code Reviewer"');
		expect(reviewer).toContain("You review diffs line by line and block on missing tests.");
		expect(reviewer).toContain("`/skill:deslop`");
		expect(reviewer).toContain("`github`");

		const writerSkill = skills.find((name) => name !== "agent-code-reviewer") ?? "";
		expect(writerSkill).toMatch(/^agent-[0-9a-f]{8}$/u);
		const writer = await readFile(join(paths.skillsRoot, writerSkill, "SKILL.md"), "utf8");
		expect(writer).toContain('alias: "前端写手"');
		// No prompt of its own: the preset persona it ran on is written in.
		expect(writer).toContain("You are the production specialist.");
		expect(writer).not.toContain("Capabilities it was limited to");

		expect(report).toMatchObject({ convertedProfiles: 2, rewrittenTasks: 0, noticePending: true });
		expect([...(report?.skills ?? [])].sort()).toEqual(skills);
	});

	it("points tasks bound to a converted profile at its skill and unbinds every other task", async () => {
		const vettaHome = await home();
		await writeProfileLibrary(vettaHome);
		const tasks = taskList(boundTasks());

		const report = await retireAgentProfiles({ vettaHome, mutateScheduledTasks: tasks.mutate, log: quiet });

		expect(tasks.read().map((entry) => [entry.id, entry.prompt, Object.hasOwn(entry, "agentProfileId")])).toEqual([
			["daily-review", "/skill:agent-code-reviewer\nReview yesterday's merges.", false],
			["plugin-bound", "Collect the release notes.", false],
			["deleted-profile", "Summarize the inbox.", false],
			["plain", "Back up the notes.", false],
		]);
		expect(report?.rewrittenTasks).toBe(1);
	});

	it("moves the library and avatars into the archive and hands out the notice once", async () => {
		const vettaHome = await home();
		await writeProfileLibrary(vettaHome);
		const paths = agentProfileRetirementPaths(vettaHome);

		await retireAgentProfiles({ vettaHome, mutateScheduledTasks: taskList([]).mutate, log: quiet });

		await expect(stat(paths.profilesRoot)).rejects.toThrow();
		await expect(stat(paths.avatarsRoot)).rejects.toThrow();
		const archived = JSON.parse(await readFile(join(paths.archiveRoot, "profiles.json"), "utf8"));
		expect(archived.profiles).toHaveLength(4);
		expect(await readFile(join(paths.archiveRoot, "agent-avatars", "reviewer.png"), "utf8")).toBe("png");

		expect(await takeAgentProfileRetirementNotice(paths.archiveRoot)).toEqual({
			convertedProfiles: 2,
			rewrittenTasks: 0,
			archivePath: paths.archiveRoot,
		});
		expect(await takeAgentProfileRetirementNotice(paths.archiveRoot)).toBeNull();
	});

	it("keeps a skill the user already has under the natural name", async () => {
		const vettaHome = await home();
		await writeProfileLibrary(vettaHome);
		const paths = agentProfileRetirementPaths(vettaHome);
		await mkdir(join(paths.skillsRoot, "agent-code-reviewer"), { recursive: true });
		await writeFile(
			join(paths.skillsRoot, "agent-code-reviewer", "SKILL.md"),
			"---\nname: agent-code-reviewer\n---\n",
		);
		const tasks = taskList(boundTasks());

		await retireAgentProfiles({ vettaHome, mutateScheduledTasks: tasks.mutate, log: quiet });

		expect(await readFile(join(paths.skillsRoot, "agent-code-reviewer", "SKILL.md"), "utf8")).not.toContain(
			"converted-from-agent-profile",
		);
		expect(await readFile(join(paths.skillsRoot, "agent-code-reviewer-2", "SKILL.md"), "utf8")).toContain(
			"You review diffs line by line",
		);
		expect(tasks.read()[0]?.prompt).toBe("/skill:agent-code-reviewer-2\nReview yesterday's merges.");
	});

	it("converges when run again, including after a run that stopped before archiving", async () => {
		const vettaHome = await home();
		await writeProfileLibrary(vettaHome);
		const paths = agentProfileRetirementPaths(vettaHome);
		const tasks = taskList(boundTasks());
		const first = await retireAgentProfiles({ vettaHome, mutateScheduledTasks: tasks.mutate, log: quiet });
		const skillsAfterFirst = (await readdir(paths.skillsRoot)).sort();
		const tasksAfterFirst = structuredClone(tasks.read());
		// As if the first run had stopped before moving the library away.
		await mkdir(paths.profilesRoot, { recursive: true });
		await rename(join(paths.archiveRoot, "profiles.json"), paths.profilesFile);

		const second = await retireAgentProfiles({ vettaHome, mutateScheduledTasks: tasks.mutate, log: quiet });
		const third = await retireAgentProfiles({ vettaHome, mutateScheduledTasks: tasks.mutate, log: quiet });

		expect((await readdir(paths.skillsRoot)).sort()).toEqual(skillsAfterFirst);
		expect(tasks.read()).toEqual(tasksAfterFirst);
		expect(second).toEqual(first);
		expect(third).toEqual(first);
		await expect(stat(paths.profilesFile)).rejects.toThrow();
	});

	it("tells the user nothing when only plugin profiles existed", async () => {
		const vettaHome = await home();
		const paths = agentProfileRetirementPaths(vettaHome);
		await mkdir(paths.profilesRoot, { recursive: true });
		await writeFile(
			paths.profilesFile,
			JSON.stringify({
				schemaVersion: 1,
				revision: 1,
				profiles: [profile(ids.plugin, "Researcher", { source: { kind: "plugin", pluginId: "preset-agent" } })],
			}),
		);

		const report = await retireAgentProfiles({ vettaHome, mutateScheduledTasks: taskList([]).mutate, log: quiet });

		expect(report).toMatchObject({ convertedProfiles: 0, noticePending: false });
		await expect(stat(paths.skillsRoot)).rejects.toThrow();
		expect(await takeAgentProfileRetirementNotice(paths.archiveRoot)).toBeNull();
	});

	it("archives an unreadable library without converting anything", async () => {
		const vettaHome = await home();
		const paths = agentProfileRetirementPaths(vettaHome);
		await mkdir(paths.profilesRoot, { recursive: true });
		await writeFile(paths.profilesFile, "{ not json");

		const report = await retireAgentProfiles({ vettaHome, mutateScheduledTasks: taskList([]).mutate, log: quiet });

		expect(report?.convertedProfiles).toBe(0);
		expect(await readFile(join(paths.archiveRoot, "profiles.json"), "utf8")).toBe("{ not json");
	});

	it("does nothing on an installation that never had profiles", async () => {
		const vettaHome = await home();
		const tasks = taskList([task("plain", "Back up the notes.")]);

		const report = await retireAgentProfiles({ vettaHome, mutateScheduledTasks: tasks.mutate, log: quiet });

		expect(report).toBeUndefined();
		await expect(stat(join(vettaHome, "archive"))).rejects.toThrow();
		expect(tasks.read()[0]?.prompt).toBe("Back up the notes.");
	});
});

describe("retiring a released installation, where profiles live in the Agent Team tree", () => {
	it("converts the user's library profiles, then the Team skill carries the personas itself", async () => {
		const root = await mkdtemp(join(tmpdir(), "vetta-profile-retirement-"));
		roots.push(root);
		const data = await writeLegacyAgentTeamFixture(root);
		const profilePaths = agentProfileRetirementPaths(data.home);
		const teamPaths = agentTeamRetirementPaths(data.home);
		const tasks = taskList([task("weekly", "Ship the weekly build.", data.profiles.developer)]);

		const profiles = await retireAgentProfiles({
			vettaHome: data.home,
			mutateScheduledTasks: tasks.mutate,
			log: quiet,
		});
		await retireAgentTeams({ vettaHome: data.home, language: "en", log: quiet });

		// Master and Developer were the user's; the Team-only copy and the plugin's Researcher are not converted.
		expect([...(profiles?.skills ?? [])].sort()).toEqual(["agent-developer", "agent-master"]);
		expect(tasks.read()[0]?.prompt).toBe("/skill:agent-developer\nShip the weekly build.");
		const teamSkill = await readFile(join(teamPaths.skillsRoot, "team-dev", "SKILL.md"), "utf8");
		expect(teamSkill).not.toContain("agentProfile");
		expect(teamSkill).toContain("You are the production specialist.");
		expect(teamSkill).toContain("You red-team every change before it ships.");

		// Once the Team tree is archived, a later launch finds the earlier report and converts nothing again.
		const again = await retireAgentProfiles({ vettaHome: data.home, mutateScheduledTasks: tasks.mutate, log: quiet });
		expect(again).toEqual(profiles);
		await expect(stat(profilePaths.profilesFile)).rejects.toThrow();
	});
});
