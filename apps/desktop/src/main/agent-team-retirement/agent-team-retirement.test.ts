import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { codingAgentSessionShardPath } from "@vetta/coding-agent/bootstrap";
import { swarmSkillColorForName } from "@vetta/coding-agent/resources";
import {
	FileConversationRuntimeSessionCatalog,
	FileConversationRuntimeSessionFileHistoryReader,
} from "@vetta/runtime-node/conversation";
import { afterEach, describe, expect, it } from "vitest";
import { parseSkillFile } from "../skills/swarm-skill-document.js";
import { retireAgentTeams } from "./agent-team-retirement.js";
import { takeAgentTeamRetirementNotice } from "./agent-team-retirement-report.js";
import { type LegacyAgentTeamFixture, writeLegacyAgentTeamFixture } from "./legacy-agent-team-fixture.testing.js";
import { agentTeamRetirementPaths } from "./legacy-agent-team-sources.js";

const roots: string[] = [];
const quiet = { info: () => undefined, warn: () => undefined };

afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture(): Promise<LegacyAgentTeamFixture> {
	const root = await mkdtemp(join(tmpdir(), "vetta-team-retirement-"));
	roots.push(root);
	return writeLegacyAgentTeamFixture(root);
}

/** The sessions the sidebar would list for a directory, via the runtime's own catalog. */
async function listSidebar(cwd: string, sessionDir: string) {
	const catalog = new FileConversationRuntimeSessionCatalog({ roots: [{ cwd, sessionDir }] });
	return catalog.listSessions(cwd, sessionDir);
}

/** The history the ordinary chat view reads for a session file. */
async function historyText(path: string): Promise<string[]> {
	const { history } = await new FileConversationRuntimeSessionFileHistoryReader().read(path);
	return history.flatMap((entry) => {
		if (entry.type !== "message") return [];
		const { content } = entry.message;
		if (typeof content === "string") return [content];
		return content.flatMap((part) => (part.type === "text" ? [part.text] : []));
	});
}

/** Every file under a directory with its content digest; lock files are process state, not data. */
async function snapshotTree(root: string): Promise<Record<string, string>> {
	const result: Record<string, string> = {};
	const walk = async (directory: string): Promise<void> => {
		for (const entry of await readdir(directory, { withFileTypes: true })) {
			const path = join(directory, entry.name);
			if (entry.isDirectory()) await walk(path);
			else if (!entry.name.endsWith(".lock")) {
				result[relative(root, path)] = createHash("sha256")
					.update(await readFile(path))
					.digest("hex");
			}
		}
	};
	await walk(root);
	return result;
}

describe("retireAgentTeams", () => {
	it("turns Team conversations into ordinary conversations and keeps member records out of the sidebar", async () => {
		const data = await fixture();
		const paths = agentTeamRetirementPaths(data.home);

		const report = await retireAgentTeams({ vettaHome: data.home, language: "zh", log: quiet });

		const chats = await listSidebar(paths.conversationCwd, paths.conversationSessionDir);
		expect(chats.map((session) => session.name).sort()).toEqual([
			"[团队] Fix the login bug",
			"[团队] Sidecar sidecar-a",
			"[团队] Sidecar sidecar-b",
			"[团队] 增长小组",
		]);
		const projectSessionDir = codingAgentSessionShardPath(data.projectPath, join(data.home, "agent"));
		const projectList = await listSidebar(data.projectPath, projectSessionDir);
		expect(projectList.map((session) => session.name)).toEqual(["[团队] Plan the checkout redesign"]);

		// Member execution records are nowhere the sidebar looks, but every one of them is in the archive.
		const listed = [...chats, ...projectList].map((session) => session.path);
		const memberPaths = [
			...data.sessions.devSession.memberPaths,
			...data.sessions.chineseSession.memberPaths,
			...data.sessions.projectSession.memberPaths,
			...data.sessions.sidecarWithConversation.memberPaths,
		];
		for (const path of memberPaths) {
			expect(listed).not.toContain(path);
			await expect(stat(path)).rejects.toThrow();
		}
		const archived = Object.keys(await snapshotTree(paths.archiveRoot)).filter((path) =>
			/\/members\/[^/]+\.conversation\.jsonl$/u.test(path),
		);
		expect(archived).toHaveLength(memberPaths.length);

		expect(report).toMatchObject({ convertedTeams: 2, convertedConversations: 5, noticePending: true });
	});

	it("opens a converted Team conversation as an ordinary conversation with its history", async () => {
		const data = await fixture();
		const paths = agentTeamRetirementPaths(data.home);
		await retireAgentTeams({ vettaHome: data.home, language: "en", log: quiet });

		const catalog = new FileConversationRuntimeSessionCatalog({
			roots: [{ cwd: paths.conversationCwd, sessionDir: paths.conversationSessionDir }],
		});
		const chats = await catalog.listSessions(paths.conversationCwd, paths.conversationSessionDir);
		const dev = chats.find((session) => session.name === "[Team] Fix the login bug");
		if (!dev) throw new Error("converted Team conversation is missing");
		// The runtime claims the file as one of its own conversations, which is what lets the app resume it.
		await expect(catalog.ownsSession(dev.path)).resolves.toBe(true);
		// A task that was running when the app quit is not continued: the history ends where it stopped.
		expect(await historyText(dev.path)).toEqual(["Please handle: Fix the login bug", "Plan: split the work."]);

		// The per-session Team workspace became this conversation's chat workspace, files included.
		expect(dirname(dev.cwd)).toBe(paths.conversationCwd);
		await expect(readFile(join(dev.cwd, "draft.md"), "utf8")).resolves.toBe("work in progress");
		const chinese = chats.find((session) => session.name === "[Team] 增长小组");
		await expect(readFile(join(chinese?.cwd ?? "", "notes.md"), "utf8")).resolves.toBe("共享笔记");
	});

	it("imports schema-v1 sidecar events that never reached a conversation", async () => {
		const data = await fixture();
		const paths = agentTeamRetirementPaths(data.home);
		await retireAgentTeams({ vettaHome: data.home, language: "en", log: quiet });

		const chats = await listSidebar(paths.conversationCwd, paths.conversationSessionDir);
		for (const name of ["[Team] Sidecar sidecar-a", "[Team] Sidecar sidecar-b"]) {
			const session = chats.find((candidate) => candidate.name === name);
			expect(await historyText(session?.path ?? "")).toEqual(["Old question", "Old answer"]);
		}
	});

	it("writes a skill for each user Team, but not for a Team a plugin provides", async () => {
		const data = await fixture();
		const paths = agentTeamRetirementPaths(data.home);
		// The user already has a skill with the natural name; the Team must not overwrite it.
		await mkdir(join(paths.skillsRoot, "team-dev"), { recursive: true });
		await writeFile(join(paths.skillsRoot, "team-dev", "SKILL.md"), "---\nname: team-dev\ndescription: mine\n---\n");

		const report = await retireAgentTeams({ vettaHome: data.home, language: "en", log: quiet });

		expect(await readFile(join(paths.skillsRoot, "team-dev", "SKILL.md"), "utf8")).toContain("description: mine");
		const dev = await readFile(join(paths.skillsRoot, "team-dev-2", "SKILL.md"), "utf8");
		expect(dev).toContain("name: team-dev-2");
		expect(dev).toContain('alias: "Dev Team"');
		expect(dev).toContain("You take the lead role, @lead.");
		expect(dev).toContain("Always ask the auditor before declaring done.");
		expect(dev).toContain("Run the unit tests after every change.");
		// Agent profiles are retired too, so every persona travels in the skill: the library Developer's preset
		// persona and the Team-only copy's own prompt alike.
		expect(dev).toContain("You are the production specialist.");
		expect(dev).toContain("You red-team every change before it ships.");
		expect(dev).not.toContain("agentProfile");
		// A Team is a way to run a swarm: the user starts it with `/`, the model never picks it on its own.
		const parsed = parseSkillFile(dev, "team-dev-2");
		expect(parsed.swarmColor).toBe(swarmSkillColorForName("team-dev-2"));
		expect(parsed.frontmatter["disable-model-invocation"]).toBe(true);

		const skills = (await readdir(paths.skillsRoot)).sort();
		expect(skills).toHaveLength(3);
		expect(report?.skills).toEqual(expect.arrayContaining(["team-dev-2"]));
		const chineseSkill = report?.skills.find((name) => name !== "team-dev-2") ?? "";
		expect(chineseSkill).toMatch(/^team-[0-9a-f]{8}$/u);
		expect(await readFile(join(paths.skillsRoot, chineseSkill, "SKILL.md"), "utf8")).toContain('alias: "增长小组"');
	});

	it("moves every Team input into the archive and hands out the notice once", async () => {
		const data = await fixture();
		const paths = agentTeamRetirementPaths(data.home);
		await retireAgentTeams({ vettaHome: data.home, language: "en", log: quiet });

		for (const input of [paths.configRoot, paths.sidecarRoot, paths.ownershipCatalog]) {
			await expect(stat(input)).rejects.toThrow();
		}
		const archived = await snapshotTree(paths.archiveRoot);
		expect(Object.keys(archived)).toEqual(
			expect.arrayContaining([
				"conversation-ownership.v1.json",
				"desktop-app-agent-teams/sessions/sidecar-a.json",
				"desktop-app-agent-teams/sessions/broken.json",
				"agent-teams/index.json",
				"agent-teams/member-model-preferences.json",
			]),
		);
		expect(Object.keys(archived).some((path) => /^agent-teams\/teams\/.+\/team\.json$/u.test(path))).toBe(true);

		await expect(takeAgentTeamRetirementNotice(paths.archiveRoot)).resolves.toEqual({
			convertedTeams: 2,
			convertedConversations: 5,
			archivePath: paths.archiveRoot,
		});
		await expect(takeAgentTeamRetirementNotice(paths.archiveRoot)).resolves.toBeNull();
	});

	it("has no effect when run again", async () => {
		const data = await fixture();
		await retireAgentTeams({ vettaHome: data.home, language: "zh", log: quiet });
		const before = await snapshotTree(dirname(data.home));

		const report = await retireAgentTeams({ vettaHome: data.home, language: "zh", log: quiet });

		expect(await snapshotTree(dirname(data.home))).toEqual(before);
		expect(report).toMatchObject({ convertedTeams: 2, convertedConversations: 5 });
	});

	it("converges when an earlier run stopped before archiving its inputs", async () => {
		const data = await fixture();
		const paths = agentTeamRetirementPaths(data.home);
		await retireAgentTeams({ vettaHome: data.home, language: "zh", log: quiet });
		const finished = await snapshotTree(dirname(data.home));
		// Put the inputs back where they were, as if the process died just before the final moves.
		await rename(join(paths.archiveRoot, "agent-teams"), paths.configRoot);
		await rename(join(paths.archiveRoot, "desktop-app-agent-teams"), paths.sidecarRoot);
		await rename(join(paths.archiveRoot, "conversation-ownership.v1.json"), paths.ownershipCatalog);

		await retireAgentTeams({ vettaHome: data.home, language: "zh", log: quiet });

		const resumed = await snapshotTree(dirname(data.home));
		const withoutSnapshots = (tree: Record<string, string>) =>
			Object.fromEntries(Object.entries(tree).filter(([path]) => !path.endsWith(".snapshot.json")));
		expect(withoutSnapshots(resumed)).toEqual(withoutSnapshots(finished));
	});

	it("does nothing on an install that never had Agent Team data", async () => {
		const root = await mkdtemp(join(tmpdir(), "vetta-team-retirement-empty-"));
		roots.push(root);
		const home = join(root, ".vetta");
		await mkdir(home, { recursive: true });

		await expect(retireAgentTeams({ vettaHome: home, language: "zh", log: quiet })).resolves.toBeUndefined();
		expect(await readdir(home)).toEqual([]);
	});
});
