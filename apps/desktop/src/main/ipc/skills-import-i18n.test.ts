import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// 技能清单与技能目录走真实的 skill-service，落在临时目录里；只替换它跨出进程的边界。
const state = await vi.hoisted(async () => {
	const { mkdtempSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { join: joinPath } = await import("node:path");
	return {
		handlers: new Map<string, (...args: unknown[]) => unknown>(),
		home: mkdtempSync(joinPath(tmpdir(), "vetta-skill-import-")),
	};
});

vi.mock("electron", () => ({
	app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" },
	ipcMain: {
		handle: (channel: string, handler: (...args: unknown[]) => unknown) => state.handlers.set(channel, handler),
		removeHandler: (channel: string) => state.handlers.delete(channel),
	},
}));
vi.mock("../config/desktop-config-store.js", () => ({ readConfigSync: () => ({ language: "en" }) }));
vi.mock("@vetta/action-rpc", () => ({ getVettaHomePath: () => state.home }));
vi.mock("../abilities/ability-ledger.js", () => ({
	recordAbilityInstall: vi.fn(),
	removeAbilityLedgerEntry: vi.fn(),
}));
vi.mock("../app-monitor/app-monitor-service.js", () => ({ recordAppMonitorEvent: vi.fn() }));
vi.mock("../plugins/plugin-catalog.js", () => ({
	listPlugins: vi.fn(async () => []),
	pluginAgentContributionService: {},
}));
vi.mock("../builtin-skills.js", () => ({
	builtinSkillText: vi.fn(),
	getBuiltinSkillPaths: () => [],
	isBuiltinSkillFile: () => false,
	readBuiltinSkillsManifest: () => ({}),
}));
vi.mock("../agent-runtime/resource-runtime.js", () => ({ createDesktopSkillResourceRuntime: vi.fn() }));
vi.mock("./fs.js", () => ({ allowProjectRoot: vi.fn() }));

import { applyLanguagePreference, initAppLanguage } from "../i18n/index.js";
import { registerSkillsIpc } from "./skills.js";

const HAN = /[\u4e00-\u9fff]/;

function zipWith(files: Record<string, string>): Buffer {
	const zip = new AdmZip();
	for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content, "utf8"));
	return zip.toBuffer();
}

const skillMd = (frontmatter: string): string => `---\n${frontmatter}\n---\nBody\n`;

async function importCustom(buffer: Buffer): Promise<unknown> {
	const handler = state.handlers.get("vetta:skills:import-custom");
	if (!handler) throw new Error("handler not registered");
	return await handler({}, buffer);
}

describe("skill import errors follow the app language", () => {
	let dispose: () => void;

	beforeAll(() => {
		dispose = registerSkillsIpc();
	});

	afterAll(() => {
		dispose();
		rmSync(state.home, { recursive: true, force: true });
	});

	beforeEach(() => {
		rmSync(join(state.home, "skills"), { recursive: true, force: true });
		rmSync(join(state.home, "skills-manifest.json"), { force: true });
		initAppLanguage();
		applyLanguagePreference("en");
	});

	const cases: Array<[string, () => Buffer, string]> = [
		["an empty archive", () => Buffer.from([0x50]), "The archive is empty or not a valid archive"],
		[
			"an unsupported format",
			() => Buffer.from("plain text, not an archive"),
			"Only .zip and .tar.gz / .tgz archives are supported",
		],
		["no SKILL.md", () => zipWith({ "readme.txt": "hi" }), "SKILL.md was not found in the archive"],
		[
			"a missing name",
			() => zipWith({ "SKILL.md": skillMd("description: d") }),
			"The SKILL.md frontmatter is missing the name field",
		],
		[
			"a missing description",
			() => zipWith({ "SKILL.md": skillMd("name: demo") }),
			"The SKILL.md frontmatter is missing the description field",
		],
		[
			"an invalid name",
			() => zipWith({ "SKILL.md": skillMd("name: Bad_Name\ndescription: d") }),
			"name can only contain lowercase letters, numbers and hyphens (1–64 characters)",
		],
	];

	for (const [label, build, expected] of cases) {
		it(`reports ${label} in English`, async () => {
			await expect(importCustom(build())).rejects.toThrow(expected);
		});
	}

	it("imports a valid skill, then reports a duplicate in English", async () => {
		const archive = zipWith({ "SKILL.md": skillMd("name: demo-skill\ndescription: A demo") });

		await expect(importCustom(archive)).resolves.toEqual({ name: "demo-skill", type: "skill" });
		const stored = JSON.parse(readFileSync(join(state.home, "skills-manifest.json"), "utf8")) as Record<
			string,
			unknown
		>;
		expect(Object.keys(stored)).toEqual(["demo-skill"]);
		expect(existsSync(join(state.home, "skills", "demo-skill", "SKILL.md"))).toBe(true);

		await expect(importCustom(archive)).rejects.toThrow("A skill named demo-skill already exists");
	});

	it("keeps the Chinese text when the language is Chinese", async () => {
		applyLanguagePreference("zh");

		await expect(importCustom(zipWith({ "readme.txt": "hi" }))).rejects.toThrow("压缩包中未找到 SKILL.md");
		const error = await importCustom(zipWith({ "SKILL.md": skillMd("name: Bad\ndescription: d") })).catch(
			(caught: Error) => caught,
		);
		expect(HAN.test((error as Error).message)).toBe(true);
	});
});
