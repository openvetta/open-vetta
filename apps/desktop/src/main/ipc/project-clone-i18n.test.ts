import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ exitCode: 128 }));

vi.mock("node:child_process", () => ({
	spawn: () => {
		const child = new EventEmitter() as EventEmitter & { stderr: EventEmitter; kill: () => void };
		child.stderr = new EventEmitter();
		child.kill = () => {};
		// git exits non-zero without writing anything to stderr
		queueMicrotask(() => child.emit("close", mocks.exitCode));
		return child;
	},
}));
vi.mock("electron", () => ({
	app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" },
	ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
vi.mock("../config/desktop-config-store.js", () => ({ readConfigSync: () => ({ language: "en" }) }));
vi.mock("../logger.js", () => ({ getAppLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../runtimes/manager.js", () => ({ getRuntimeManager: () => ({ shouldBlockGitCommand: () => false }) }));

import { applyLanguagePreference, initAppLanguage } from "../i18n/index.js";
import { cloneProject } from "./project-clone.js";

describe("git clone fallback message follows the app language", () => {
	let parent: string;

	beforeEach(() => {
		parent = mkdtempSync(join(tmpdir(), "vetta-clone-i18n-"));
		initAppLanguage();
		applyLanguagePreference("en");
	});

	afterEach(() => rmSync(parent, { recursive: true, force: true }));

	it("explains a silent git failure in English", async () => {
		mocks.exitCode = 128;

		const result = await cloneProject({ requestId: "r1", url: "https://example.com/a/b.git", parentDir: parent });

		expect(result).toEqual({ error: { code: "clone-failed", message: "git exited with code 128" } });
	});

	it("keeps the Chinese text when the language is Chinese", async () => {
		applyLanguagePreference("zh");
		mocks.exitCode = 1;

		const result = await cloneProject({ requestId: "r2", url: "https://example.com/a/b.git", parentDir: parent });

		expect(result).toEqual({ error: { code: "clone-failed", message: "git 退出码 1" } });
	});
});
