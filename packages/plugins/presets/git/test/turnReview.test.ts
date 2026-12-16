import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PluginAgentApi, PluginCommandApi } from "@vetta-org/plugin-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setGitCommand, setStorageApi } from "../src/git/runtime";
import { DEFAULT_SETTINGS, saveSettings } from "../src/git/settings";
import { registerTurnLedger } from "../src/git/turnLedger";
import {
	addReviewComment,
	applyTurnFiles,
	flushTurnReviewSaves,
	getTurnReview,
	handleConversationEvent,
	hydrateTurnReviews,
	resetTurnReviews,
	setReviewNote,
	turnFileGroups,
} from "../src/git/turnReview";
import { parseNumstatZ, snapshotFileDiff } from "../src/git/turnSnapshot";

const PREFIX = join(tmpdir(), "vetta-git-turn-");
let root: string;
/** Plugin storage kept in memory; it outlives `resetTurnReviews`, as the disk outlives a restart. */
const storageFiles = new Map<string, string>();

const git = (...args: string[]): string =>
	execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const write = (path: string, content: string): void => writeFileSync(join(root, path), content);
const read = (path: string): string => readFileSync(join(root, path), "utf8");

/** Runs real git inside the fixture repository, honouring `env` like the host does. */
function fixtureCommand(): PluginCommandApi {
	return {
		appIcon: async () => null,
		spawn: async () => {
			throw new Error("not used");
		},
		run: async (_file, args = [], options) => {
			if (options?.cwd !== root) throw new Error("Fixture command escaped temporary repository");
			try {
				const stdout = execFileSync("git", args, {
					cwd: root,
					encoding: "utf8",
					env: { ...process.env, ...options.env },
					stdio: ["ignore", "pipe", "pipe"],
				});
				return { exitCode: 0, stdout, stderr: "" };
			} catch (error) {
				const failed = error as { status?: number; stdout?: string; stderr?: string };
				return { exitCode: failed.status ?? 1, stdout: failed.stdout ?? "", stderr: failed.stderr ?? "" };
			}
		},
	};
}

async function startTurn(): Promise<void> {
	await handleConversationEvent({ type: "turn-start" });
}

async function endTurn(): Promise<void> {
	await handleConversationEvent({ type: "turn-end", stopReason: "stop" });
}

beforeEach(async () => {
	root = realpathSync(mkdtempSync(PREFIX));
	git("init", "-b", "main");
	git("config", "user.name", "Fixture");
	git("config", "user.email", "fixture@example.com");
	git("config", "core.hooksPath", join(root, "no-hooks"));
	git("config", "commit.gpgsign", "false");
	git("config", "core.autocrlf", "false");
	write("app.ts", "one\ntwo\nthree\n");
	write("old-name.ts", "keep me\n");
	write("gone.ts", "bye\n");
	git("add", "--", "app.ts", "old-name.ts", "gone.ts");
	git("commit", "-m", "initial");
	setGitCommand(fixtureCommand());
	storageFiles.clear();
	setStorageApi({
		readFile: async (path: string) => storageFiles.get(path) ?? null,
		writeFile: async (path: string, data: string) => {
			storageFiles.set(path, data);
			return { revision: "1", changedPaths: [path] };
		},
	} as never);
	resetTurnReviews();
	await handleConversationEvent({
		type: "conversation-changed",
		conversation: { id: "s1", cwd: root, sessionPath: null, model: null, isStreaming: false },
	});
});

afterEach(() => {
	resetTurnReviews();
	if (root.startsWith(realpathSync(tmpdir()))) rmSync(root, { recursive: true, force: true });
});

describe("turn review over real snapshots", () => {
	it("lists what the turn changed even in files that were already modified", async () => {
		// The user had unfinished work in app.ts before asking the agent anything.
		write("app.ts", "one\nTWO (user)\nthree\n");
		await startTurn();
		write("app.ts", "one\nTWO (user)\nthree\nfour (agent)\n");
		await endTurn();

		const review = getTurnReview(root);
		expect(review?.files).toEqual([
			expect.objectContaining({ path: "app.ts", code: "M", additions: 1, deletions: 0 }),
		]);
		// The diff is the turn's own edit, not the user's earlier one.
		const patch = await snapshotFileDiff(review!.repo, review!.before, review!.after, review!.files[0]!);
		expect(patch).toContain("+four (agent)");
		expect(patch).not.toContain("+TWO (user)");
	});

	it("leaves out the lock files Office and LibreOffice keep beside open documents", async () => {
		// Word was open on the report when the turn started, and closed by the time it ended.
		write("~$report.docx", "owner");
		await startTurn();
		write("report.docx", "rewritten");
		unlinkSync(join(root, "~$report.docx"));
		write(".~lock.sheet.xlsx#", "lock");
		write("~WRL0001.tmp", "autosave");
		await endTurn();

		expect(getTurnReview(root)?.files.map((file) => file.path)).toEqual(["report.docx"]);
	});

	it("shows no card when the only files that changed were Office lock files", async () => {
		await startTurn();
		write("~$report.docx", "owner");
		await endTurn();

		expect(getTurnReview(root)).toBeNull();
	});

	it("takes the card down and stops snapshotting once it is turned off in settings", async () => {
		await hydrateTurnReviews();
		await startTurn();
		write("app.ts", "changed by the agent\n");
		await endTurn();
		expect(getTurnReview(root)).not.toBeNull();

		await saveSettings({ ...DEFAULT_SETTINGS, turnReview: "off" });
		expect(getTurnReview(root)).toBeNull();

		await startTurn();
		write("app.ts", "changed again\n");
		await endTurn();
		expect(getTurnReview(root)).toBeNull();
	});

	it("reverts a whole turn and restores it again without touching the index", async () => {
		write("staged-by-user.ts", "mine\n");
		git("add", "--", "staged-by-user.ts");
		await startTurn();
		write("app.ts", "one\nchanged\nthree\n");
		git("mv", "old-name.ts", "new-name.ts");
		rmSync(join(root, "gone.ts"));
		write("fresh.ts", "brand new\n");
		await endTurn();

		const review = getTurnReview(root)!;
		const listed = review.files.map((file) => `${file.code} ${file.origPath ? `${file.origPath} -> ` : ""}${file.path}`);
		expect(listed.sort()).toEqual(["A fresh.ts", "D gone.ts", "M app.ts", "R old-name.ts -> new-name.ts"]);
		const indexBefore = git("diff", "--cached", "--name-status");

		const all = review.files.map((file) => file.path);
		expect(await applyTurnFiles(root, all, "revert")).toEqual({ status: "done" });
		expect(read("app.ts")).toBe("one\ntwo\nthree\n");
		expect(read("gone.ts")).toBe("bye\n");
		expect(read("old-name.ts")).toBe("keep me\n");
		expect(existsSync(join(root, "new-name.ts"))).toBe(false);
		expect(existsSync(join(root, "fresh.ts"))).toBe(false);
		// Work the user staged before the turn is untouched, and so is the index.
		expect(read("staged-by-user.ts")).toBe("mine\n");
		expect(git("diff", "--cached", "--name-status")).toBe(indexBefore);
		expect(getTurnReview(root)?.reverted.size).toBe(4);

		expect(await applyTurnFiles(root, all, "restore")).toEqual({ status: "done" });
		expect(read("app.ts")).toBe("one\nchanged\nthree\n");
		expect(read("fresh.ts")).toBe("brand new\n");
		expect(read("new-name.ts")).toBe("keep me\n");
		expect(existsSync(join(root, "gone.ts"))).toBe(false);
		expect(getTurnReview(root)?.reverted.size).toBe(0);
	});

	it("refuses to overwrite edits made after the turn unless forced", async () => {
		await startTurn();
		write("app.ts", "agent\n");
		await endTurn();
		write("app.ts", "user fixed it afterwards\n");

		expect(await applyTurnFiles(root, ["app.ts"], "revert")).toEqual({ status: "conflict", paths: ["app.ts"] });
		expect(read("app.ts")).toBe("user fixed it afterwards\n");

		expect(await applyTurnFiles(root, ["app.ts"], "revert", true)).toEqual({ status: "done" });
		expect(read("app.ts")).toBe("one\ntwo\nthree\n");
	});

	it("shows nothing for a turn that changed no files, and hides the card while a turn runs", async () => {
		await startTurn();
		write("app.ts", "edited\n");
		await endTurn();
		expect(getTurnReview(root)).not.toBeNull();

		await startTurn();
		expect(getTurnReview(root)).toBeNull();
		await endTurn();
		expect(getTurnReview(root)).toBeNull();
	});

	it("never leaves the snapshot in git's own index", async () => {
		await startTurn();
		write("untracked.ts", "x\n");
		await endTurn();
		expect(getTurnReview(root)?.files.map((file) => file.path)).toEqual(["untracked.ts"]);
		expect(git("status", "--porcelain")).toBe("?? untracked.ts");
	});
});

describe("turn review across an app restart", () => {
	/** Forget everything in memory, as quitting the app does, and read the saved state back. */
	async function restart(): Promise<void> {
		await flushTurnReviewSaves();
		resetTurnReviews();
		await hydrateTurnReviews();
	}

	it("brings back the files, what was put back and the unsent comments", async () => {
		await startTurn();
		write("app.ts", "one\nchanged\nthree\n");
		write("fresh.ts", "brand new\n");
		await endTurn();
		expect(await applyTurnFiles(root, ["fresh.ts"], "revert")).toEqual({ status: "done" });
		addReviewComment(root, { path: "app.ts", side: "additions", start: 2, end: 2, body: "why?", excerpt: ["changed"] });
		setReviewNote(root, "overall");

		await restart();

		const review = getTurnReview(root);
		expect(review?.files.map((file) => file.path).sort()).toEqual(["app.ts", "fresh.ts"]);
		expect([...review!.reverted]).toEqual(["fresh.ts"]);
		expect(review?.comments).toEqual([expect.objectContaining({ id: "c1", body: "why?" })]);
		expect(review?.note).toBe("overall");
		// The restored review still drives the worktree: put the reverted file forward again.
		expect(await applyTurnFiles(root, ["fresh.ts"], "restore")).toEqual({ status: "done" });
		expect(read("fresh.ts")).toBe("brand new\n");
		// Ids keep counting past the saved ones, so removing one never removes another.
		addReviewComment(root, { path: "app.ts", side: "additions", start: 1, end: 1, body: "more", excerpt: ["one"] });
		expect(getTurnReview(root)?.comments.map((comment) => comment.id)).toEqual(["c1", "c2"]);
	});

	it("does not bring back a review the next turn already replaced", async () => {
		await startTurn();
		write("app.ts", "edited\n");
		await endTurn();
		await flushTurnReviewSaves();
		resetTurnReviews();
		await handleConversationEvent({
			type: "conversation-changed",
			conversation: { id: "s1", cwd: root, sessionPath: null, model: null, isStreaming: false },
		});
		// A turn starts before the saved state has been read back.
		await startTurn();
		await hydrateTurnReviews();
		expect(getTurnReview(root)).toBeNull();
	});

	it("drops a saved review whose snapshots git no longer has", async () => {
		await startTurn();
		write("app.ts", "edited\n");
		await endTurn();
		await flushTurnReviewSaves();
		const saved = storageFiles.get("turn-reviews.json")!;
		const missing = "0".repeat(40);
		storageFiles.set("turn-reviews.json", saved.replaceAll(getTurnReview(root)!.before, missing));

		resetTurnReviews();
		await hydrateTurnReviews();
		expect(getTurnReview(root)).toBeNull();
	});
});

describe("turn review alongside other writers in the same directory", () => {
	type Handler = (context: unknown) => Promise<unknown>;
	let hooks: Map<string, Handler>;

	beforeEach(() => {
		hooks = new Map();
		// Stands in for the host: it calls these around each tool call of every session.
		const agent = {
			registerHook: (registration: { eventName: string; handler: Handler }) => {
				hooks.set(registration.eventName, registration.handler);
				return { dispose() {} };
			},
		} as unknown as PluginAgentApi;
		registerTurnLedger(agent);
	});

	/** One tool call as the host runs it: pre hook, the tool's writes, post hook. */
	async function tool(id: string, run: () => void | Promise<void>, { session = "s1", name = "edit", seen = true } = {}): Promise<void> {
		// The conversation reports its own calls; another session's never reach it.
		if (seen) await handleConversationEvent({ type: "tool-call-start", toolCallId: id, toolName: name });
		const context = (eventName: string) => ({
			session: { id: session, cwd: root, scenario: "project" },
			event: { eventName, sessionId: session, cwd: root, toolUseId: id, tool: { hostName: name, kind: "file-edit" } },
		});
		await hooks.get("PreToolUse")?.(context("PreToolUse"));
		await run();
		await hooks.get("PostToolUse")?.(context("PostToolUse"));
	}

	const sources = () =>
		Object.fromEntries((getTurnReview(root)?.files ?? []).map((file) => [file.path, file.source ?? "turn"]));

	it("lists another agent's files apart and never puts them back", async () => {
		await startTurn();
		await tool("t1", () => write("app.ts", "one\ntwo\nthree\nfour (agent)\n"));
		// An agent in a terminal writes in the same directory while the model is thinking.
		write("other-agent.ts", "theirs\n");
		write("gone.ts", "rewritten by them\n");
		await endTurn();

		expect(sources()).toEqual({ "app.ts": "turn", "other-agent.ts": "other", "gone.ts": "other" });
		const review = getTurnReview(root)!;
		expect(review.additions).toBe(1);
		expect(turnFileGroups(review).revertable.map((file) => file.path)).toEqual(["app.ts"]);

		// "Revert all" on everything the card shows only touches the turn's own file.
		await applyTurnFiles(root, review.files.map((file) => file.path), "revert");
		expect(read("app.ts")).toBe("one\ntwo\nthree\n");
		expect(read("other-agent.ts")).toBe("theirs\n");
		expect(read("gone.ts")).toBe("rewritten by them\n");
	});

	it("marks a file both the turn and something else changed as mixed", async () => {
		await startTurn();
		write("app.ts", "one\ntwo (them)\nthree\n");
		await tool("t1", () => write("app.ts", "one\ntwo (them)\nthree\nfour (agent)\n"));
		await endTurn();
		expect(sources()).toEqual({ "app.ts": "mixed" });
		expect(turnFileGroups(getTurnReview(root)!).revertable).toEqual([]);
	});

	it("credits a shell command with every file it wrote", async () => {
		await startTurn();
		await tool("b1", () => {
			write("generated.ts", "codegen\n");
			write("app.ts", "formatted\n");
		}, { name: "bash" });
		await endTurn();
		expect(sources()).toEqual({ "generated.ts": "turn", "app.ts": "turn" });
	});

	it("shows no card when only something else changed files", async () => {
		await startTurn();
		await tool("r1", () => {}, { name: "read" });
		write("app.ts", "edited in the user's editor\n");
		await endTurn();
		expect(getTurnReview(root)).toBeNull();
	});

	it("does not credit a tool call of another session working in the same directory", async () => {
		await startTurn();
		await tool("t1", () => write("app.ts", "mine\n"));
		await tool("x1", () => write("gone.ts", "another session\n"), { session: "s2", seen: false });
		await endTurn();
		expect(sources()).toEqual({ "app.ts": "turn", "gone.ts": "other" });
	});

	it("credits codemode sub-calls and a session id the hook reports differently", async () => {
		await startTurn();
		await tool(
			"cm",
			() => tool("cm#1", () => write("fresh.ts", "from a script\n"), { session: "continued", name: "write", seen: false }),
			{ session: "continued", name: "codemode" },
		);
		await endTurn();
		expect(sources()).toEqual({ "fresh.ts": "turn" });
		expect(getTurnReview(root)?.unverified).toBe(false);
	});

	it("falls back to listing everything as the turn's when a call left no record", async () => {
		await startTurn();
		// The conversation saw an edit the hooks never reported.
		await handleConversationEvent({ type: "tool-call-start", toolCallId: "lost", toolName: "edit" });
		write("app.ts", "edited by the lost call\n");
		await endTurn();
		const review = getTurnReview(root)!;
		expect(sources()).toEqual({ "app.ts": "turn" });
		expect(review.unverified).toBe(true);
	});

	it("keeps who changed what across an app restart", async () => {
		await startTurn();
		await tool("t1", () => write("app.ts", "mine\n"));
		write("other-agent.ts", "theirs\n");
		await endTurn();
		await flushTurnReviewSaves();
		resetTurnReviews();
		await hydrateTurnReviews();
		expect(sources()).toEqual({ "app.ts": "turn", "other-agent.ts": "other" });
	});
});

describe("parseNumstatZ", () => {
	it("reads plain rows, renames and binary files", () => {
		const raw = "2\t1\tsrc/a.ts\0" + "0\t0\t\0old.ts\0new.ts\0" + "-\t-\timg.png\0";
		expect([...parseNumstatZ(raw)]).toEqual([
			["src/a.ts", { additions: 2, deletions: 1, binary: false }],
			["new.ts", { additions: 0, deletions: 0, binary: false }],
			["img.png", { additions: 0, deletions: 0, binary: true }],
		]);
	});
});
