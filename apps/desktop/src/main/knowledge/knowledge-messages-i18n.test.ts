import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// 知识库目录与桌面配置（含语言偏好）都走真实实现，落在临时 VETTA_HOME 里；
// 只替换 Electron 这个进程外边界。
vi.mock("electron", () => ({ app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" } }));

const HAN = /[\u4e00-\u9fff]/;
const roots: string[] = [];
const previousHome = process.env[VETTA_HOME_ENV];

type Raws = typeof import("./raws-fs.js");
type Controller = typeof import("./knowledge-round-controller.js");

async function load(language: "en" | "zh"): Promise<{ home: string; raws: Raws; round: Controller }> {
	const home = mkdtempSync(join(tmpdir(), "vetta-kb-i18n-"));
	roots.push(home);
	writeFileSync(join(home, "desktop-config.json"), JSON.stringify({ language }), "utf8");
	process.env[VETTA_HOME_ENV] = home;
	vi.resetModules();
	const { initAppLanguage } = await import("../i18n/index.js");
	initAppLanguage();
	return {
		home,
		raws: await import("./raws-fs.js"),
		round: await import("./knowledge-round-controller.js"),
	};
}

/** 一个可以从外部放行的 Promise（不用 Promise.withResolvers：本项目的 tsconfig lib 版本不含它）。 */
function deferred(): { promise: Promise<void>; resolve: () => void } {
	const state = { resolve: () => {} };
	const promise = new Promise<void>((resolve) => {
		state.resolve = resolve;
	});
	return { promise, resolve: () => state.resolve() };
}

function newController(round: Controller, root: string) {
	const noop = () => {};
	return new round.KnowledgeRoundController({
		sessionFactory: { create: async () => ({}) as never },
		getKnowledgeRoot: () => root,
		sessionCwd: join(root, "cwd"),
		sessionDir: join(root, "sessions"),
		effects: {
			processingChanged: noop,
			statusesChanged: noop,
			recordProcessingRound: noop,
			recordProcessingUsage: noop,
			recordSnapshot: noop,
			recordProcessingOutcome: noop,
		} as never,
		rawsLock: { begin: async () => {}, end: async () => {} },
		temporaryDirectory: { create: async () => root, remove: async () => {} },
		logger: { info: noop, warn: noop },
		now: () => "2026-07-31T00:00:00.000Z",
	});
}

// 首次 import 要转译整个知识库模块图；每个用例又要 resetModules 重新读取随 VETTA_HOME 变化的路径，
// 所以先热身一次，让用例里的重新加载复用已转译的代码，不占用例自己的超时预算。
// raws-fs 在加载时就会初始化日志（logger.ts 在模块加载时算出日志目录，并迁移旧日志、安排清理），
// 因此热身之前必须先把 VETTA_HOME 指到临时目录，否则这些副作用会落在用户真实的应用目录里。
beforeAll(async () => {
	const warmupHome = mkdtempSync(join(tmpdir(), "vetta-kb-i18n-warmup-"));
	roots.push(warmupHome);
	process.env[VETTA_HOME_ENV] = warmupHome;
	await import("../i18n/index.js");
	await import("./raws-fs.js");
	await import("./knowledge-round-controller.js");
}, 60_000);

afterAll(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("knowledge base errors follow the app language", () => {
	it("reports invalid names and paths in English", async () => {
		const { raws } = await load("en");

		await expect(raws.createKnowledgeBase("../escape")).rejects.toThrow("Invalid name: ../escape");
		await expect(raws.createKnowledgeBase("a/b")).rejects.toThrow("Invalid name: a/b");
		await expect(raws.renameKnowledgeEntry("kb", "..", "x")).rejects.toThrow(/^Invalid (name|path): /);
	});

	it("reports an existing knowledge base or entry in English, for create and rename", async () => {
		const { raws } = await load("en");
		await raws.createKnowledgeBase("notes");
		await raws.createKnowledgeBase("other");

		await expect(raws.createKnowledgeBase("notes")).rejects.toThrow(
			"A knowledge base with this name already exists: notes",
		);
		await expect(raws.renameKnowledgeBase("other", "notes")).rejects.toThrow(
			"A knowledge base with this name already exists: notes",
		);
	});

	it("reports an existing entry on rename in English", async () => {
		const { home, raws } = await load("en");
		await raws.createKnowledgeBase("notes");
		const dir = join(home, "knowledges", "raws", "notes");
		writeFileSync(join(dir, "a.md"), "a");
		writeFileSync(join(dir, "b.md"), "b");

		await expect(raws.renameKnowledgeEntry("notes", "a.md", "b.md")).rejects.toThrow(
			"An item with this name already exists: b.md",
		);
		expect(existsSync(join(dir, "a.md"))).toBe(true);
	});

	it("refuses to delete or rename the default knowledge base, in English", async () => {
		const { raws } = await load("en");

		await expect(raws.deleteKnowledgeBase(raws.DEFAULT_KNOWLEDGE_BASE)).rejects.toThrow(
			"The default knowledge base cannot be deleted",
		);
		await expect(raws.renameKnowledgeBase(raws.DEFAULT_KNOWLEDGE_BASE, "renamed")).rejects.toThrow(
			"The default knowledge base cannot be renamed",
		);
	});

	it("refuses a second maintenance run while one is in progress, in English", async () => {
		const { home, round } = await load("en");
		const controller = newController(round, join(home, "knowledges"));
		const gate = deferred();
		const entered = deferred();
		const first = controller.runMaintenance(async () => {
			entered.resolve();
			await gate.promise;
		});
		await entered.promise;

		const second = await controller.runMaintenance(async () => "unreachable").catch((error: Error) => error.message);
		gate.resolve();
		await first;

		expect(second).toBe("The knowledge base is being organized. Try again in a moment");
	});

	it("never leaks Chinese into the English messages", async () => {
		const { raws } = await load("en");
		await raws.createKnowledgeBase("notes");
		const messages = await Promise.all(
			[
				raws.createKnowledgeBase("notes"),
				raws.createKnowledgeBase("a/b"),
				raws.deleteKnowledgeBase(raws.DEFAULT_KNOWLEDGE_BASE),
				raws.renameKnowledgeBase(raws.DEFAULT_KNOWLEDGE_BASE, "x"),
			].map((attempt) =>
				attempt.then(
					() => "",
					(error: Error) => error.message,
				),
			),
		);

		expect(messages.every(Boolean)).toBe(true);
		expect(messages.filter((message) => HAN.test(message))).toEqual([]);
	});

	it("follows the saved language and keeps the Chinese text in Chinese", async () => {
		const { raws } = await load("zh");
		await raws.createKnowledgeBase("notes");

		await expect(raws.createKnowledgeBase("notes")).rejects.toThrow("知识库已存在: notes");
		await expect(raws.deleteKnowledgeBase(raws.DEFAULT_KNOWLEDGE_BASE)).rejects.toThrow("默认知识库不可删除");
		await expect(raws.createKnowledgeBase("a/b")).rejects.toThrow("非法名称: a/b");
	});
});
