import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
	handlers: new Map<string, (...args: unknown[]) => unknown>(),
	home: "",
	manifest: {} as Record<string, unknown>,
}));

vi.mock("electron", () => ({
	app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" },
	ipcMain: {
		handle: (channel: string, handler: (...args: unknown[]) => unknown) => state.handlers.set(channel, handler),
		removeHandler: (channel: string) => state.handlers.delete(channel),
	},
}));
vi.mock("../config/desktop-config-store.js", () => ({ readConfigSync: () => ({ language: "en" }) }));
vi.mock("@vetta/action-rpc", () => ({ getVettaHomePath: () => state.home }));
vi.mock("../abilities/ability-ledger.js", () => ({ recordAbilityInstall: vi.fn() }));
vi.mock("../builtin-skills.js", () => ({ getBuiltinSkillPaths: () => [] }));
vi.mock("../plugins/plugin-catalog.js", () => ({ pluginAgentContributionService: {} }));
vi.mock("./fs.js", () => ({ allowProjectRoot: vi.fn() }));
vi.mock("../skills/skill-service.js", () => ({
	getDesktopSkillService: () => ({}),
	getSkillBaseDir: () => join(state.home, "skills"),
	readSkillsManifest: () => state.manifest,
	writeSkillsManifest: (next: Record<string, unknown>) => {
		state.manifest = next;
	},
	recordSkillResourceEvent: vi.fn(),
}));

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

	beforeAll(async () => {
		state.home = await mkdtemp(join(tmpdir(), "vetta-skill-import-"));
		dispose = registerSkillsIpc();
	});

	afterAll(async () => {
		dispose();
		await rm(state.home, { recursive: true, force: true });
	});

	beforeEach(() => {
		state.manifest = {};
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
		expect(Object.keys(state.manifest)).toEqual(["demo-skill"]);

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
