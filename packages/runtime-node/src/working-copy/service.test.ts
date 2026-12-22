import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { WorkingCopyService } from "./service.js";
import type { OpenResult, WorkingCopy } from "./types.js";

const MARKER = new RegExp(`^(?:${"<".repeat(7)}|${">".repeat(7)}|${"=".repeat(7)}$)`, "m");
const IDENTITY = {
	GIT_AUTHOR_NAME: "Test",
	GIT_AUTHOR_EMAIL: "test@localhost",
	GIT_COMMITTER_NAME: "Test",
	GIT_COMMITTER_EMAIL: "test@localhost",
};
const BINARY = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02, 0x03]);

function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, { cwd, env: { ...process.env, ...IDENTITY }, encoding: "utf8" });
}

interface Fixture {
	readonly kind: "git-worktree" | "clone";
	/** The coordinator's directory, holding a.txt, sub/c.txt, img.bin and gone.txt. */
	/** Where the service keeps its copies. */
	readonly root: string;
	readonly dir: string;
	readonly service: WorkingCopyService;
}

const temps: string[] = [];
const coordinatorDirs: string[] = [];

async function tempDir(name: string): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), `vetta-working-copy-${name}-`)));
	temps.push(dir);
	return dir;
}

async function seed(dir: string): Promise<void> {
	await mkdir(join(dir, "sub"), { recursive: true });
	await writeFile(join(dir, "a.txt"), "one\ntwo\nthree\nfour\nfive\n");
	await writeFile(join(dir, "sub", "c.txt"), "c\n");
	await writeFile(join(dir, "img.bin"), BINARY);
	await writeFile(join(dir, "gone.txt"), "soon deleted\n");
}

/** Copy-on-write where the platform has it; a plain copy elsewhere keeps the protocol covered. */
const plainCopy = (sources: readonly string[], into: string) =>
	promisify(execFile)("cp", ["-R", "-p", ...sources, `${into}/`]).then(() => undefined);

const fixtures: Record<Fixture["kind"], () => Promise<Fixture>> = {
	async "git-worktree"() {
		const dir = await tempDir("repo");
		git(dir, "init", "-q", "-b", "main");
		await seed(dir);
		git(dir, "add", "-A");
		git(dir, "commit", "-q", "-m", "seed");
		coordinatorDirs.push(dir);
		const root = await tempDir("root");
		return { kind: "git-worktree", root, dir, service: service(root) };
	},
	async clone() {
		const dir = await tempDir("plain");
		await seed(dir);
		coordinatorDirs.push(dir);
		const root = await tempDir("root");
		return {
			kind: "clone",
			root,
			dir,
			service: service(root, process.platform === "darwin" ? undefined : plainCopy),
		};
	},
};

function service(root: string, cloneEntries?: typeof plainCopy): WorkingCopyService {
	return new WorkingCopyService({
		root,
		resolveGit: async () => "git",
		...(cloneEntries ? { cloneEntries } : {}),
	});
}

function copyOf(result: OpenResult): WorkingCopy {
	if (result.kind !== "copy") throw new Error(`Expected a copy, got ${result.reason}`);
	return result.copy;
}

async function text(path: string): Promise<string> {
	return readFile(path, "utf8");
}

async function edit(path: string, content: string | Buffer): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, content);
}

async function filesWithMarkers(dir: string): Promise<string[]> {
	const found: string[] = [];
	for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
		if (!entry.isFile() || entry.parentPath.includes(`${join(dir, ".git")}`)) continue;
		const path = join(entry.parentPath, entry.name);
		if (MARKER.test(await text(path))) found.push(path);
	}
	return found;
}

afterEach(async () => {
	// Invariant: the coordinator's directory never holds a conflict marker.
	for (const dir of coordinatorDirs.splice(0)) expect(await filesWithMarkers(dir)).toEqual([]);
	await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe.each(["git-worktree", "clone"] as const)("working copies (%s)", (kind) => {
	it("opens a copy holding the directory as it is now", async () => {
		const { dir, service } = await fixtures[kind]();
		await edit(join(dir, "a.txt"), "uncommitted\n");
		await edit(join(dir, "new.txt"), "untracked\n");

		const copy = copyOf(await service.open({ id: "w1", dir }));

		expect(copy).toMatchObject({ kind, coordinatorDir: dir, status: "open" });
		expect(copy.path).not.toBe(dir);
		expect(await text(join(copy.cwd, "a.txt"))).toBe("uncommitted\n");
		expect(await text(join(copy.cwd, "new.txt"))).toBe("untracked\n");
		expect(await readFile(join(copy.cwd, "img.bin"))).toEqual(BINARY);
		// Opening again under the same id returns the same copy.
		expect(copyOf(await service.open({ id: "w1", dir }))).toEqual(copy);
	});

	it("syncs the coordinator's changes into the copy without touching the worker's", async () => {
		const { dir, service } = await fixtures[kind]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await edit(join(dir, "a.txt"), "ONE\ntwo\nthree\nfour\nfive\n");
		await edit(join(dir, "added.txt"), "from the user\n");
		await edit(join(copy.path, "a.txt"), "one\ntwo\nthree\nfour\nFIVE\n");
		await edit(join(copy.path, "sub", "c.txt"), "worker\n");

		const result = await service.sync("w1");

		expect(result.status).toBe("synced");
		expect(await text(join(copy.path, "a.txt"))).toBe("ONE\ntwo\nthree\nfour\nFIVE\n");
		expect(await text(join(copy.path, "added.txt"))).toBe("from the user\n");
		expect(await text(join(copy.path, "sub", "c.txt"))).toBe("worker\n");
		expect(await text(join(dir, "sub", "c.txt"))).toBe("c\n");
	});

	it("leaves a text conflict in the copy and lands only once the worker resolves it", async () => {
		const { dir, service } = await fixtures[kind]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await edit(join(dir, "a.txt"), "one\nuser\nthree\nfour\nfive\n");
		await edit(join(copy.path, "a.txt"), "one\nworker\nthree\nfour\nfive\n");

		expect(await service.land("w1")).toEqual({ status: "conflicted", conflicts: [{ path: "a.txt", kind: "text" }] });
		expect(MARKER.test(await text(join(copy.path, "a.txt")))).toBe(true);
		expect(await text(join(dir, "a.txt"))).toBe("one\nuser\nthree\nfour\nfive\n");

		// Landing again before resolving changes nothing.
		expect(await service.land("w1")).toEqual({ status: "conflicted", conflicts: [{ path: "a.txt", kind: "text" }] });

		await edit(join(copy.path, "a.txt"), "one\nuser and worker\nthree\nfour\nfive\n");
		expect(await service.land("w1")).toMatchObject({ status: "landed", files: ["a.txt"] });
		expect(await text(join(dir, "a.txt"))).toBe("one\nuser and worker\nthree\nfour\nfive\n");
	});

	it("lands edits, new files and deletions as uncommitted changes", async () => {
		const { dir, service } = await fixtures[kind]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await edit(join(copy.path, "a.txt"), "one\ntwo\nthree\nfour\nfive\nsix\n");
		await edit(join(copy.path, "sub", "new.txt"), "new\n");
		await rm(join(copy.path, "gone.txt"));

		const result = await service.land("w1");

		expect(result).toMatchObject({ status: "landed", files: ["a.txt", "gone.txt", "sub/new.txt"] });
		expect(await text(join(dir, "a.txt"))).toBe("one\ntwo\nthree\nfour\nfive\nsix\n");
		expect(await text(join(dir, "sub", "new.txt"))).toBe("new\n");
		expect(existsSync(join(dir, "gone.txt"))).toBe(false);
		if (kind === "git-worktree") {
			expect(git(dir, "diff", "--cached", "--name-only")).toBe("");
			expect(git(dir, "log", "--oneline")).toMatch(/^\S+ seed\n$/);
		}
		// Nothing new since: landing again writes nothing.
		expect(await service.land("w1")).toEqual({ status: "landed", files: [], landingId: null });
	});

	it("returns retry when the user edits a landing file between sync and merge-back", async () => {
		const { dir, service } = await fixtures[kind]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await edit(join(copy.path, "a.txt"), "one\ntwo\nthree\nfour\nworker\n");
		expect((await service.sync("w1")).status).toBe("synced");
		await edit(join(dir, "a.txt"), "user\ntwo\nthree\nfour\nfive\n");

		expect(await service.mergeBack("w1")).toEqual({ status: "retry", files: ["a.txt"] });
		expect(await text(join(dir, "a.txt"))).toBe("user\ntwo\nthree\nfour\nfive\n");

		// The next landing syncs first and merges both.
		expect(await service.land("w1")).toMatchObject({ status: "landed", files: ["a.txt"] });
		expect(await text(join(dir, "a.txt"))).toBe("user\ntwo\nthree\nfour\nworker\n");
	});

	it("treats a binary file both sides changed as a conflict the worker settles", async () => {
		const { dir, service } = await fixtures[kind]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		const userBytes = Buffer.from([0x00, 0x75, 0x73, 0x65, 0x72]);
		const workerBytes = Buffer.from([0x00, 0x77, 0x6f, 0x72, 0x6b]);
		await edit(join(dir, "img.bin"), userBytes);
		await edit(join(copy.path, "img.bin"), workerBytes);

		const result = await service.land("w1");

		if (result.status !== "conflicted") throw new Error(`Expected a conflict, got ${result.status}`);
		const [conflict] = result.conflicts;
		if (conflict?.kind !== "whole-file" || !conflict.copyVersion) throw new Error("Expected a whole-file conflict");
		expect(conflict.path).toBe("img.bin");
		expect(await readFile(conflict.copyVersion)).toEqual(workerBytes);
		expect(await readFile(join(copy.path, "img.bin"))).toEqual(userBytes);
		expect(await readFile(join(dir, "img.bin"))).toEqual(userBytes);

		// Left alone, the user's version stays; the worker keeps its own by putting it back.
		expect(await service.land("w1")).toEqual({ status: "landed", files: [], landingId: null });
		await edit(join(copy.path, "img.bin"), await readFile(conflict.copyVersion));
		expect(await service.land("w1")).toMatchObject({ status: "landed", files: ["img.bin"] });
		expect(await readFile(join(dir, "img.bin"))).toEqual(workerBytes);
	});

	it("undoes a landing in the coordinator's directory while the copy keeps its changes", async () => {
		const { dir, service } = await fixtures[kind]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await edit(join(copy.path, "a.txt"), "landed\n");
		await edit(join(copy.path, "fresh.txt"), "fresh\n");
		const landed = await service.land("w1");
		if (landed.status !== "landed" || !landed.landingId) throw new Error("Expected a landing");

		await edit(join(dir, "fresh.txt"), "edited by the user\n");
		expect(await service.undo("w1", landed.landingId)).toEqual({ status: "changed", files: ["fresh.txt"] });
		expect(await text(join(dir, "a.txt"))).toBe("landed\n");

		expect(await service.undo("w1", landed.landingId, { force: true })).toEqual({
			status: "undone",
			files: ["a.txt", "fresh.txt"],
		});
		expect(await text(join(dir, "a.txt"))).toBe("one\ntwo\nthree\nfour\nfive\n");
		expect(existsSync(join(dir, "fresh.txt"))).toBe(false);
		expect(await service.undo("w1", landed.landingId)).toEqual({ status: "unavailable" });

		// The copy still has its work, and lands it again.
		expect((await service.sync("w1")).status).toBe("synced");
		expect(await text(join(copy.path, "a.txt"))).toBe("landed\n");
		expect(await service.land("w1")).toMatchObject({ status: "landed", files: ["a.txt", "fresh.txt"] });
		expect(await text(join(dir, "a.txt"))).toBe("landed\n");
	});

	it("measures what is waiting to land, so a landed or reverted copy reads as clean", async () => {
		const { dir, service } = await fixtures[kind]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		const clean = (await service.measure("w1")).hash;

		await edit(join(dir, "a.txt"), "the user's edit\n");
		expect((await service.measure("w1")).hash).toBe(clean);

		await edit(join(copy.path, "sub", "c.txt"), "worker\n");
		expect((await service.measure("w1")).files).toBe(1);
		const changed = (await service.measure("w1")).hash;
		expect(changed).not.toBe(clean);
		await edit(join(copy.path, "sub", "c.txt"), "worker, again\n");
		const changedAgain = (await service.measure("w1")).hash;
		expect(changedAgain).not.toBe(changed);

		expect(await service.land("w1")).toMatchObject({ status: "landed", files: ["sub/c.txt"] });
		expect((await service.measure("w1")).hash).toBe(clean);

		expect((await service.measure("w1")).files).toBe(0);
		await edit(join(copy.path, "fresh.txt"), "fresh\n");
		expect((await service.measure("w1")).hash).not.toBe(clean);
		await rm(join(copy.path, "fresh.txt"));
		expect((await service.measure("w1")).hash).toBe(clean);
	});

	it("restores a discarded copy with its changes uncommitted, ready to land", async () => {
		const { dir, service } = await fixtures[kind]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await edit(join(copy.path, "a.txt"), "worker\n");
		await edit(join(copy.path, "sub", "made.txt"), "made\n");

		expect(await service.discard("w1")).toMatchObject({ status: "discarded" });
		expect(existsSync(copy.path)).toBe(false);
		expect(await text(join(dir, "a.txt"))).toBe("one\ntwo\nthree\nfour\nfive\n");
		await expect(service.land("w1")).rejects.toThrow(/discarded/);

		expect(await service.restore("w1")).toMatchObject({ status: "open", path: copy.path });
		expect(await text(join(copy.path, "a.txt"))).toBe("worker\n");
		expect(await text(join(copy.path, "sub", "made.txt"))).toBe("made\n");
		if (kind === "git-worktree") {
			expect(git(copy.path, "status", "--porcelain").split("\n").filter(Boolean).sort()).toEqual([
				" M a.txt",
				"?? sub/made.txt",
			]);
		}
		expect(await service.land("w1")).toMatchObject({ status: "landed", files: ["a.txt", "sub/made.txt"] });
		expect(await text(join(dir, "sub", "made.txt"))).toBe("made\n");
	});

	it("lands one copy at a time, so concurrent landings both arrive", async () => {
		const { dir, service } = await fixtures[kind]();
		const first = copyOf(await service.open({ id: "w1", dir }));
		const second = copyOf(await service.open({ id: "w2", dir }));
		await edit(join(first.path, "a.txt"), "first\ntwo\nthree\nfour\nfive\n");
		await edit(join(second.path, "a.txt"), "one\ntwo\nthree\nfour\nsecond\n");

		const results = await Promise.all([service.land("w1"), service.land("w2")]);

		expect(results.map((result) => result.status)).toEqual(["landed", "landed"]);
		expect(await text(join(dir, "a.txt"))).toBe("first\ntwo\nthree\nfour\nsecond\n");
	});

	it("forgets a copy for good", async () => {
		const { dir, service } = await fixtures[kind]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await service.discard("w1");

		await service.forget("w1");

		expect(await service.get("w1")).toBeUndefined();
		expect(existsSync(copy.path)).toBe(false);
		if (kind === "git-worktree") {
			expect(git(dir, "for-each-ref", "refs/vetta/")).toBe("");
			expect(git(dir, "worktree", "list").trim().split("\n")).toHaveLength(1);
		}
	});
});

describe.each(["git-worktree", "clone"] as const)("cleaning up working copies (%s)", (kind) => {
	const DAY = 24 * 60 * 60 * 1000;
	const unusedFor = async (root: string, id: string, ms: number) => {
		const at = new Date(Date.now() - ms);
		await utimes(join(root, id, "state.json"), at, at);
	};

	it("forgets idle copies without work, keeps the rest, and can open a forgotten one again", async () => {
		const { root, dir, service } = await fixtures[kind]();
		const [clean, changed, landed, discarded, recent] = await Promise.all(
			["clean", "changed", "landed", "discarded", "recent"].map(async (id) =>
				copyOf(await service.open({ id, dir })),
			),
		);
		if (!clean || !changed || !landed || !discarded || !recent) throw new Error("Expected five copies");
		await edit(join(changed.path, "a.txt"), "not landed\n");
		await edit(join(landed.path, "sub", "c.txt"), "landed\n");
		await service.land("landed");
		await edit(join(discarded.path, "a.txt"), "thrown away\n");
		await service.discard("discarded");
		for (const id of ["clean", "changed", "landed", "discarded"]) await unusedFor(root, id, 15 * DAY);

		expect([...(await service.prune(14 * DAY))].sort()).toEqual(["clean", "discarded", "landed"]);

		expect(existsSync(clean.path)).toBe(false);
		expect(await text(join(changed.path, "a.txt"))).toBe("not landed\n");
		expect(existsSync(recent.path)).toBe(true);
		expect(await text(join(dir, "sub", "c.txt"))).toBe("landed\n");
		expect(copyOf(await service.open({ id: "clean", dir })).cwd).toBe(clean.cwd);
	});

	it("counts opening and measuring as use", async () => {
		const { root, dir, service } = await fixtures[kind]();
		await service.open({ id: "w1", dir });
		await unusedFor(root, "w1", 15 * DAY);
		await service.measure("w1");
		expect(await service.prune(14 * DAY)).toEqual([]);
		await unusedFor(root, "w1", 15 * DAY);
		await service.open({ id: "w1", dir });
		expect(await service.prune(14 * DAY)).toEqual([]);
	});
});

describe("working copies of a git repository", () => {
	it("runs the worker in the same subdirectory of the copy", async () => {
		const { dir, service } = await fixtures["git-worktree"]();

		const copy = copyOf(await service.open({ id: "w1", dir: join(dir, "sub") }));

		expect(copy.coordinatorDir).toBe(dir);
		expect(copy.cwd).toBe(join(copy.path, "sub"));
		expect(await text(join(copy.cwd, "c.txt"))).toBe("c\n");
	});

	it("keeps the executable bit", async () => {
		const { dir, service } = await fixtures["git-worktree"]();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await edit(join(copy.path, "run.sh"), "#!/bin/sh\n");
		execFileSync("chmod", ["+x", join(copy.path, "run.sh")]);

		await service.land("w1");

		expect((await stat(join(dir, "run.sh"))).mode & 0o111).not.toBe(0);
	});
});

describe("working copies of a plain directory", () => {
	it("gives the worker dependency directories but never compares or lands them", async () => {
		const { dir, service } = await fixtures.clone();
		await edit(join(dir, "node_modules", "dep", "index.js"), "dep\n");
		await edit(join(dir, "packages", "app", "index.js"), "app\n");
		await edit(join(dir, "packages", "app", "node_modules", "dep", "index.js"), "nested\n");

		const copy = copyOf(await service.open({ id: "w1", dir }));

		expect(await text(join(copy.path, "node_modules", "dep", "index.js"))).toBe("dep\n");
		expect(await text(join(copy.path, "packages", "app", "index.js"))).toBe("app\n");
		expect(await text(join(copy.path, "packages", "app", "node_modules", "dep", "index.js"))).toBe("nested\n");
		await edit(join(copy.path, "node_modules", "added", "index.js"), "installed by the worker\n");
		await edit(join(copy.path, "packages", "app", "index.js"), "changed\n");
		expect((await service.measure("w1")).files).toBe(1);
		expect(await service.land("w1")).toMatchObject({ status: "landed", files: ["packages/app/index.js"] });
		expect(existsSync(join(dir, "node_modules", "added"))).toBe(false);
	});

	it("keeps up when a file becomes a directory and back", async () => {
		const { dir, service } = await fixtures.clone();
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await rm(join(copy.path, "gone.txt"));
		await edit(join(copy.path, "gone.txt", "inner.txt"), "inside\n");
		expect((await service.measure("w1")).files).toBe(2);
		await rm(join(copy.path, "gone.txt"), { recursive: true });
		await edit(join(copy.path, "gone.txt"), "a file again\n");
		expect(await service.land("w1")).toMatchObject({ status: "landed", files: ["gone.txt"] });
		expect(await text(join(dir, "gone.txt"))).toBe("a file again\n");
		expect((await service.measure("w1")).files).toBe(0);
	});

	it("leaves nothing behind but the base once a look at the copy is over", async () => {
		const root = await tempDir("root");
		const dir = await tempDir("plain");
		await seed(dir);
		const service = new WorkingCopyService({ root, resolveGit: async () => "git", cloneEntries: plainCopy });
		const copy = copyOf(await service.open({ id: "w1", dir }));
		await edit(join(copy.path, "a.txt"), "worker\n");
		await service.measure("w1");
		await service.land("w1");
		expect(await readdir(join(root, "w1", "trees"))).toHaveLength(1);
	});
});

describe("directories that cannot be copied", () => {
	it("asks for write claims when the directory cannot be cloned cheaply", async () => {
		const dir = await tempDir("plain");
		await seed(dir);
		const service = new WorkingCopyService({
			root: await tempDir("root"),
			resolveGit: async () => "git",
			platform: "win32",
		});

		expect(await service.open({ id: "w1", dir })).toEqual({ kind: "use-claims", reason: "no-cheap-clone" });
		expect(await service.get("w1")).toBeUndefined();
	});

	it("asks for write claims when there is no git to merge with", async () => {
		const { dir } = await fixtures["git-worktree"]();
		const service = new WorkingCopyService({ root: await tempDir("root"), resolveGit: async () => null });

		expect(await service.open({ id: "w1", dir })).toEqual({ kind: "use-claims", reason: "git-unavailable" });
	});

	it("asks for write claims in a repository without a commit", async () => {
		const dir = await tempDir("unborn");
		git(dir, "init", "-q");
		await seed(dir);
		const service = new WorkingCopyService({ root: await tempDir("root"), resolveGit: async () => "git" });

		expect(await service.open({ id: "w1", dir })).toEqual({ kind: "use-claims", reason: "unborn-repository" });
	});

	it("asks for write claims when copies would live inside the directory", async () => {
		const dir = await tempDir("home");
		await seed(dir);
		const service = new WorkingCopyService({
			root: join(dir, ".vetta", "swarm"),
			resolveGit: async () => "git",
			cloneEntries: plainCopy,
		});

		expect(await service.open({ id: "w1", dir })).toEqual({ kind: "use-claims", reason: "copies-inside-directory" });
	});
});
