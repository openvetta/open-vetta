import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { PluginCommandApi } from "@vetta-org/plugin-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setGitCommand, setStorageApi } from "../src/git/runtime";
import { DEFAULT_SETTINGS, saveSettings } from "../src/git/settings";
import {
	parseIndexSizes,
	parseObjectStoreBytes,
	SHADOW_LARGE_FILE_BYTES,
	SHADOW_MAX_NEW_FILES,
	shadowRepoName,
} from "../src/git/snapshotRepo";
import {
	applyTurnFiles,
	flushTurnReviewSaves,
	getTurnReview,
	handleConversationEvent,
	hydrateTurnReviews,
	resetTurnReviews,
} from "../src/git/turnReview";
import { snapshotFileDiff } from "../src/git/turnSnapshot";

/** A project directory under no version control git knows about (an SVN checkout, say). */
let root: string;
/** The review the conversation `id` sees in the fixture directory. */
const reviewOf = (id = "s1") => getTurnReview({ id, cwd: root });
/** Stands in for the user's home: shadow repositories go to `<home>/.vetta/turn-snapshots`. */
let home: string;
const storageFiles = new Map<string, string>();

const write = (path: string, content: string | Buffer): void => {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), content);
};
const read = (path: string): string => readFileSync(join(root, path), "utf8");

function shadowDir(): string {
	return join(home, ".vetta", "turn-snapshots", shadowRepoName(root));
}

const shadowGit = (...args: string[]): string =>
	execFileSync("git", [`--git-dir=${shadowDir()}`, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Real git with the fixture home, refusing to run anywhere but the project. */
function fixtureCommand(): PluginCommandApi {
	return {
		appIcon: async () => null,
		spawn: async () => {
			throw new Error("not used");
		},
		run: async (_file, args = [], options) => {
			const dir = options?.cwd ?? (args[0] === "-C" ? args[1] : undefined);
			if (dir !== root) throw new Error("Fixture command escaped the project directory");
			try {
				const stdout = execFileSync("git", args, {
					cwd: root,
					encoding: "utf8",
					env: { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: "1", ...options?.env },
					stdio: ["ignore", "pipe", "pipe"],
					maxBuffer: 64 * 1024 * 1024,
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
	root = realpathSync(mkdtempSync(join(tmpdir(), "vetta-shadow-project-")));
	home = realpathSync(mkdtempSync(join(tmpdir(), "vetta-shadow-home-")));
	write("app.ts", "one\ntwo\nthree\n");
	write("gone.ts", "bye\n");
	write(".svn/wc.db", "svn bookkeeping\n");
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
	rmSync(root, { recursive: true, force: true });
	rmSync(home, { recursive: true, force: true });
});

describe("turn review in a directory that is not a Git repository", () => {
	it("lists, diffs, reverts and restores the turn's files without adding anything to the project", async () => {
		await startTurn();
		write("app.ts", "one\nchanged\nthree\n");
		write("fresh.ts", "brand new\n");
		rmSync(join(root, "gone.ts"));
		await endTurn();

		const review = reviewOf();
		expect(review?.repo.kind).toBe("shadow");
		expect(review?.files.map((file) => `${file.code} ${file.path}`).sort()).toEqual(["A fresh.ts", "D gone.ts", "M app.ts"]);
		const app = review!.files.find((file) => file.path === "app.ts")!;
		expect(await snapshotFileDiff(review!.repo, review!.before, review!.after, app)).toContain("+changed");

		const all = review!.files.map((file) => file.path);
		expect(await applyTurnFiles("s1", all, "revert")).toEqual({ status: "done" });
		expect(read("app.ts")).toBe("one\ntwo\nthree\n");
		expect(read("gone.ts")).toBe("bye\n");
		expect(existsSync(join(root, "fresh.ts"))).toBe(false);

		expect(await applyTurnFiles("s1", all, "restore")).toEqual({ status: "done" });
		expect(read("app.ts")).toBe("one\nchanged\nthree\n");
		expect(read("fresh.ts")).toBe("brand new\n");
		expect(existsSync(join(root, "gone.ts"))).toBe(false);

		// The project gains no `.git`; the snapshots live under the home directory.
		expect(readdirSync(root).sort()).toEqual([".svn", "app.ts", "fresh.ts"]);
		expect(existsSync(join(shadowDir(), "HEAD"))).toBe(true);
	});

	it("leaves other version control's bookkeeping and dependency folders out", async () => {
		await startTurn();
		write(".svn/wc.db", "svn rewrote this\n");
		write("node_modules/lib/index.js", "installed\n");
		write("src/feature.ts", "export {};\n");
		await endTurn();

		expect(reviewOf()?.files.map((file) => file.path)).toEqual(["src/feature.ts"]);
	});

	it("lists a new large file but never stores it, so it cannot be put back", async () => {
		await startTurn();
		write("assets/video.bin", Buffer.alloc(SHADOW_LARGE_FILE_BYTES, 7));
		write("app.ts", "edited\n");
		await endTurn();

		const review = reviewOf()!;
		const video = review.files.find((file) => file.path === "assets/video.bin");
		expect(video).toMatchObject({ code: "A", skipped: true });
		expect(await applyTurnFiles("s1", ["assets/video.bin"], "revert")).toEqual({ status: "done" });
		expect(existsSync(join(root, "assets/video.bin"))).toBe(true);
		expect(reviewOf()?.reverted.has("assets/video.bin")).toBe(false);
		// Its bytes never stay in the store.
		expect(Number(/size: (\d+)/.exec(shadowGit("count-objects", "-v"))?.[1]) * 1024).toBeLessThan(SHADOW_LARGE_FILE_BYTES);

		// Later turns neither hash it again nor report it.
		await startTurn();
		write("assets/video.bin", Buffer.alloc(SHADOW_LARGE_FILE_BYTES + 1, 8));
		write("app.ts", "edited again\n");
		await endTurn();
		expect(reviewOf()?.files.map((file) => file.path)).toEqual(["app.ts"]);
	});

	it("keeps only what the latest review needs", async () => {
		await startTurn();
		write("app.ts", "first turn\n");
		await endTurn();
		const first = reviewOf()!;

		await startTurn();
		write("app.ts", "second turn\n");
		await endTurn();
		await startTurn();
		write("app.ts", "third turn\n");
		await endTurn();

		const latest = reviewOf()!;
		expect(() => shadowGit("cat-file", "-e", `${first.before}^{tree}`)).toThrow();
		expect(shadowGit("cat-file", "-t", latest.before)).toBe("tree");
		expect(shadowGit("cat-file", "-t", latest.after)).toBe("tree");
	});

	it("keeps what another conversation's review needs while this one runs turns", async () => {
		await startTurn();
		write("app.ts", "from s1\n");
		await endTurn();
		const kept = reviewOf()!;

		await handleConversationEvent({
			type: "conversation-changed",
			conversation: { id: "s2", cwd: root, sessionPath: null, model: null, isStreaming: false },
		});
		for (const n of [1, 2, 3, 4]) {
			await startTurn();
			write(`s2-${n}.txt`, "from s2\n");
			await endTurn();
		}

		expect(shadowGit("cat-file", "-t", kept.before)).toBe("tree");
		expect(shadowGit("cat-file", "-t", kept.after)).toBe("tree");
		expect(await applyTurnFiles("s1", ["app.ts"], "revert")).toEqual({ status: "done" });
		expect(readFileSync(join(root, "app.ts"), "utf8")).toBe("one\ntwo\nthree\n");
	});

	it("comes back after a restart", async () => {
		await startTurn();
		write("app.ts", "edited\n");
		await endTurn();
		await flushTurnReviewSaves();
		resetTurnReviews();
		await hydrateTurnReviews();

		const review = reviewOf();
		expect(review?.repo).toEqual({ kind: "shadow", root, gitDir: shadowDir() });
		expect(await applyTurnFiles("s1", ["app.ts"], "revert")).toEqual({ status: "done" });
		expect(read("app.ts")).toBe("one\ntwo\nthree\n");
	});

	it("snapshots around Git repositories nested in the directory, even one without commits", async () => {
		write("tools/sub/readme.md", "inner\n");
		execFileSync("git", ["init", "-q"], { cwd: join(root, "tools/sub") });
		await startTurn();
		write("tools/sub/readme.md", "inner, edited\n");
		write("app.ts", "edited\n");
		await endTurn();

		expect(reviewOf()?.files.map((file) => file.path)).toEqual(["app.ts"]);
	});

	it("takes the review down when the directory is switched off under it", async () => {
		await startTurn();
		write("app.ts", "edited\n");
		await endTurn();
		expect(reviewOf()).not.toBeNull();

		// The user drops a huge folder in; the next snapshot (the revert's conflict check) gives up.
		for (let i = 0; i <= SHADOW_MAX_NEW_FILES; i++) write(`many/${i}.txt`, "");
		await expect(applyTurnFiles("s1", ["app.ts"], "revert")).rejects.toThrow();

		expect(reviewOf()).toBeNull();
		expect(read("app.ts")).toBe("edited\n");
		// Switched off for good: later turns take no snapshots at all.
		await startTurn();
		write("app.ts", "edited again\n");
		await endTurn();
		expect(reviewOf()).toBeNull();
		expect(shadowGit("for-each-ref", "refs/vetta/")).toBe("");
	}, 60_000);

	it("starts over when the snapshots are deleted from Settings → Storage", async () => {
		await startTurn();
		write("app.ts", "edited\n");
		await endTurn();
		rmSync(join(home, ".vetta", "turn-snapshots"), { recursive: true, force: true });

		// The turn running while the folder went away loses its review; the next one has it again.
		await startTurn();
		write("app.ts", "edited again\n");
		await endTurn();
		await startTurn();
		write("app.ts", "edited a third time\n");
		await endTurn();

		expect(reviewOf()?.files.map((file) => file.path)).toEqual(["app.ts"]);
		expect(existsSync(join(shadowDir(), "HEAD"))).toBe(true);
	});

	it("leaves Vetta's own conversation folders alone", async () => {
		root = join(home, ".vetta", "conversation", "c1");
		mkdirSync(root, { recursive: true });
		await handleConversationEvent({
			type: "conversation-changed",
			conversation: { id: "s2", cwd: root, sessionPath: null, model: null, isStreaming: false },
		});
		await startTurn();
		write("notes.md", "written by the agent\n");
		await endTurn();

		expect(reviewOf("s2")).toBeNull();
		expect(existsSync(shadowDir())).toBe(false);
	});

	it("creates no shadow repository when the card is limited to Git repositories", async () => {
		storageFiles.set("settings.json", JSON.stringify({ turnReview: "git" }));
		await hydrateTurnReviews();
		rmSync(root, { recursive: true, force: true });
		root = realpathSync(mkdtempSync(join(tmpdir(), "vetta-shadow-git-only-")));
		write("report.docx", "draft");
		await handleConversationEvent({
			type: "conversation-changed",
			conversation: { id: "s2", cwd: root, sessionPath: null, model: null, isStreaming: false },
		});
		await startTurn();
		write("report.docx", "final");
		await endTurn();

		expect(reviewOf("s2")).toBeNull();
		expect(existsSync(shadowDir())).toBe(false);
	});

	it("drops the card of a plain folder when the card is limited to Git repositories", async () => {
		await hydrateTurnReviews();
		await startTurn();
		write("app.ts", "changed\n");
		await endTurn();
		expect(reviewOf()).not.toBeNull();

		await saveSettings({ ...DEFAULT_SETTINGS, turnReview: "git" });

		expect(reviewOf()).toBeNull();
	});

	it("reviews projects in Vetta's default workspace folder, which lives under ~/.vetta", async () => {
		root = join(home, ".vetta", "workspace", "测试");
		mkdirSync(root, { recursive: true });
		write("notes.txt", "旧备注\n");
		await handleConversationEvent({
			type: "conversation-changed",
			conversation: { id: "s2", cwd: root, sessionPath: null, model: null, isStreaming: false },
		});
		await startTurn();
		write("notes.txt", "旧备注\n新备注\n");
		await endTurn();

		expect(reviewOf("s2")?.files.map((file) => file.path)).toEqual(["notes.txt"]);
		expect(existsSync(shadowDir())).toBe(true);
	});

	it("stops snapshotting a directory with too many files, for good", async () => {
		for (let i = 0; i <= SHADOW_MAX_NEW_FILES; i++) write(`many/${i}.txt`, "");
		await startTurn();
		write("app.ts", "edited\n");
		await endTurn();

		expect(reviewOf()).toBeNull();
		expect(shadowGit("config", "--get", "vetta.disabled")).toBe("true");
	}, 60_000);
});

describe("parseIndexSizes", () => {
	it("pairs each path with the size on its stat lines", () => {
		const raw =
			"a.txt\0  ctime: 1:0\n  mtime: 1:0\n  dev: 1\tino: 2\n  uid: 501\tgid: 20\n  size: 3\tflags: 0\n" +
			"dir/b c.bin\0  ctime: 1:0\n  size: 6000000\tflags: 0\n";
		expect([...parseIndexSizes(raw)]).toEqual([
			["a.txt", 3],
			["dir/b c.bin", 6_000_000],
		]);
	});
});

describe("parseObjectStoreBytes", () => {
	it("adds loose, packed and garbage sizes, which git reports in KiB", () => {
		expect(parseObjectStoreBytes("count: 4\nsize: 10\nin-pack: 2\nsize-pack: 20\nsize-garbage: 1\n")).toBe(31 * 1024);
	});
});
