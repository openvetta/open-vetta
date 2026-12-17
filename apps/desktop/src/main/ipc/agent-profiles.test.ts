import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentProfile } from "../../shared/agent-profiles.js";
import { agentBlueprintRegistry } from "../agent-profiles/agent-blueprint-registry.js";
import { AgentProfileStore } from "../agent-profiles/agent-profile-store.js";
import type { PluginAgentPreset } from "../agent-profiles/plugin-agent-presets.js";
import { registerAgentProfilesIpc } from "./agent-profiles.js";

const ipc = vi.hoisted(() => ({
	handlers: new Map<string, (...args: unknown[]) => unknown>(),
	removed: [] as string[],
	sent: [] as string[],
}));

vi.mock("electron", () => ({
	dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
	ipcMain: {
		handle: (channel: string, handler: (...args: unknown[]) => unknown) => ipc.handlers.set(channel, handler),
		removeHandler: (channel: string) => ipc.removed.push(channel),
	},
	webContents: {
		getAllWebContents: () => [{ isDestroyed: () => false, send: (channel: string) => ipc.sent.push(channel) }],
	},
}));
// 预设同步会拉起插件目录（进而拉起 electron.app）；这里注册表由用例自己填。
vi.mock("../agent-profiles/plugin-agent-preset-sync.js", () => ({ initPluginAgentPresetSync: () => undefined }));
vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ info: () => undefined, warn: () => undefined, error: () => undefined }),
}));

const builder: PluginAgentPreset = {
	pluginId: "preset-agent",
	agentId: "builder",
	blueprint: {
		id: "builder",
		nameKey: "",
		descriptionKey: "",
		systemPrompt: "You build.",
		defaultAbilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
	},
	profileName: "Builder",
	profileDescription: "",
	profileTextKeys: {},
	mentionHandle: "builder",
	legacyBlueprintIds: [],
	roles: [],
};

const roots: string[] = [];

beforeEach(() => {
	ipc.handlers.clear();
	ipc.removed.length = 0;
	ipc.sent.length = 0;
	agentBlueprintRegistry.replacePluginPresets([builder], ["preset-agent"], new Set(["builder"]));
});

afterEach(async () => {
	agentBlueprintRegistry.replacePluginPresets([]);
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function register() {
	const home = await mkdtemp(join(tmpdir(), "vetta-agent-profiles-ipc-"));
	roots.push(home);
	const profiles = new AgentProfileStore({
		file: join(home, "agent-profiles", "profiles.json"),
		legacyRoot: join(home, "agent-teams"),
	});
	return { profiles, teardown: registerAgentProfilesIpc({ profiles }) };
}

function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
	const handler = ipc.handlers.get(channel);
	if (!handler) throw new Error(`${channel} was not registered`);
	return Promise.resolve().then(() => handler({}, ...args));
}

async function listedNames(): Promise<string[]> {
	return ((await invoke("vetta:agent-profiles:list")) as AgentProfile[]).map((profile) => profile.name).sort();
}

describe("Agent profile IPC contract", () => {
	it("creates, edits and deletes a profile the renderer then lists", async () => {
		await register();

		const created = (await invoke("vetta:agent-profiles:create", {
			name: "Writer",
			mentionHandle: "writer",
			blueprintId: "builder",
		})) as AgentProfile;
		const edited = (await invoke("vetta:agent-profiles:update", created.id, {
			expectedRevision: created.revision,
			name: "Tech Writer",
			description: "",
			mentionHandle: "writer",
			abilities: { skills: [], mcpServers: [], plugins: [] },
		})) as AgentProfile;
		expect(await listedNames()).toEqual(["Builder", "Tech Writer"]);

		await invoke("vetta:agent-profiles:delete", edited.id, { expectedRevision: edited.revision });

		expect(await listedNames()).toEqual(["Builder"]);
		expect(
			((await invoke("vetta:agent-profiles:blueprints")) as { id: string }[]).map((blueprint) => blueprint.id),
		).toEqual(["builder"]);
	});

	it("rejects malformed renderer input before anything is written", async () => {
		await register();

		await expect(
			invoke("vetta:agent-profiles:create", { name: "No handle", blueprintId: "builder" }),
		).rejects.toThrow("Invalid create agent profile input");
		await expect(
			invoke("vetta:agent-profiles:create", {
				name: "Scoped",
				mentionHandle: "scoped",
				blueprintId: "builder",
				scope: { kind: "library" },
			}),
		).rejects.toThrow("Invalid create agent profile input");
		await expect(
			invoke("vetta:agent-profiles:delete", "builder", { expectedRevision: 1, expectedTeamIds: [] }),
		).rejects.toThrow("Invalid delete agent profile input");
		await expect(invoke("vetta:agent-profiles:delete", " ", { expectedRevision: 1 })).rejects.toThrow(
			"agentProfileId must be a non-empty string",
		);

		expect(await listedNames()).toEqual(["Builder"]);
	});

	it("tells renderers when plugin presets change the library, and removes every handler on teardown", async () => {
		const { profiles, teardown } = await register();
		await invoke("vetta:agent-profiles:list");

		agentBlueprintRegistry.replacePluginPresets(
			[{ ...builder, profileName: "Builder v2" }],
			["preset-agent"],
			new Set(["builder"]),
		);
		await profiles.syncPluginPresets();
		teardown();

		expect(ipc.sent).toEqual(["vetta:agent-profiles:changed"]);
		expect(ipc.removed.sort()).toEqual([...ipc.handlers.keys()].sort());
	});
});
