import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	AGENT_PROFILES_SCHEMA_VERSION,
	type AgentProfile,
	type AgentProfilesDocument,
	type CreateAgentProfileInput,
} from "../../shared/agent-profiles.js";
import { writeLegacyAgentTeamFixture } from "../agent-team-retirement/legacy-agent-team-fixture.testing.js";
import { agentBlueprintRegistry } from "./agent-blueprint-registry.js";
import { AgentProfileStore, PROVIDED_RESOURCE_WRITE_ERROR } from "./agent-profile-store.js";
import { pluginAgentProfileId } from "./plugin-agent-preset-reconcile.js";
import type { PluginAgentPreset } from "./plugin-agent-presets.js";

vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

const DEFAULT_DEVELOPER_PROMPT = "You implement the plan the leader hands you.";

/** The developer persona a plugin provides; it took over the host's old `developer` blueprint id. */
const developerPreset: PluginAgentPreset = {
	pluginId: "preset-agent",
	agentId: "builder",
	blueprint: {
		id: "developer",
		nameKey: "",
		descriptionKey: "",
		name: "Builder",
		systemPrompt: DEFAULT_DEVELOPER_PROMPT,
		defaultAbilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		source: { kind: "plugin", pluginId: "preset-agent" },
	},
	profileName: "Builder",
	profileDescription: "Builds things.",
	profileTextKeys: {},
	mentionHandle: "builder",
	legacyBlueprintIds: [],
	roles: [],
};
const PRESET_PROFILE_ID = pluginAgentProfileId("preset-agent", "builder");

const roots: string[] = [];

beforeEach(() => {
	// The fixture's provided Researcher stays declared by an installed plugin, as it is in the app.
	agentBlueprintRegistry.replacePluginPresets(
		[developerPreset],
		["preset-agent"],
		new Set(["developer", "researcher"]),
	);
});

afterEach(async () => {
	agentBlueprintRegistry.replacePluginPresets([]);
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function temporaryRoot(): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "vetta-agent-profiles-"));
	roots.push(root);
	return root;
}

/** A store laid out the way the app lays it out under a Vetta home. */
function openStore(home: string, options: { readonly createId?: () => string } = {}): AgentProfileStore {
	return new AgentProfileStore({
		file: join(home, "agent-profiles", "profiles.json"),
		legacyRoot: join(home, "agent-teams"),
		now: () => 50,
		...options,
	});
}

async function readStoredDocument(home: string): Promise<AgentProfilesDocument> {
	return JSON.parse(await readFile(join(home, "agent-profiles", "profiles.json"), "utf8")) as AgentProfilesDocument;
}

async function writeStoredProfiles(home: string, profiles: readonly AgentProfile[]): Promise<void> {
	await mkdir(join(home, "agent-profiles"), { recursive: true });
	const document: AgentProfilesDocument = { schemaVersion: AGENT_PROFILES_SCHEMA_VERSION, revision: 1, profiles };
	await writeFile(join(home, "agent-profiles", "profiles.json"), JSON.stringify(document));
}

/** Every file under a directory with its content digest. */
async function snapshotTree(root: string): Promise<Record<string, string>> {
	const result: Record<string, string> = {};
	const walk = async (directory: string): Promise<void> => {
		for (const entry of await readdir(directory, { withFileTypes: true })) {
			const path = join(directory, entry.name);
			if (entry.isDirectory()) await walk(path);
			else
				result[relative(root, path)] = createHash("sha256")
					.update(await readFile(path))
					.digest("hex");
		}
	};
	await walk(root);
	return result;
}

/** The directory the legacy index maps a profile id to. */
async function legacyAgentDirectory(home: string, id: string): Promise<string> {
	const index = JSON.parse(await readFile(join(home, "agent-teams", "index.json"), "utf8")) as {
		agents: Record<string, string>;
	};
	const directory = index.agents[id];
	if (!directory) throw new Error(`no legacy directory for ${id}`);
	return join(home, "agent-teams", "agents", directory);
}

function profile(overrides: Partial<AgentProfile> = {}): AgentProfile {
	return {
		id: "agent-1",
		revision: 1,
		name: "Reviewer",
		description: "reviews code",
		mentionHandle: "reviewer",
		blueprintId: "blueprint-1",
		systemPrompt: "You review code.",
		abilities: { selectionMode: "custom", skills: ["review"], mcpServers: ["docs"], plugins: [] },
		createdAt: 0,
		updatedAt: 0,
		...overrides,
	};
}

function agentInput(name: string, overrides: Partial<CreateAgentProfileInput> = {}): CreateAgentProfileInput {
	return { name, mentionHandle: name.toLocaleLowerCase("en-US"), blueprintId: "developer", ...overrides };
}

describe("agent profile resolution", () => {
	async function storeWith(profiles: readonly AgentProfile[]): Promise<AgentProfileStore> {
		const home = await temporaryRoot();
		await writeStoredProfiles(home, profiles);
		return openStore(home);
	}

	it("turns a custom ability selection into a configuration override and a prompt addon", async () => {
		const resolved = await (await storeWith([profile()])).resolve("agent-1");
		expect(resolved?.profile.id).toBe("agent-1");
		expect(resolved?.systemPrompt).toBe("You review code.");
		expect(resolved?.agentConfiguration).toEqual({
			template: null,
			overrides: { skills: ["review"], mcpServers: ["docs"], plugins: [] },
		});
	});

	it("leaves the override empty for `all`, so capabilities installed later stay inherited", async () => {
		const store = await storeWith([
			profile({ abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] } }),
		]);
		expect((await store.resolve("agent-1"))?.agentConfiguration.overrides).toEqual({});
	});

	it("falls back to the blueprint prompt when the profile has no override", async () => {
		const store = await storeWith([profile({ systemPrompt: undefined, blueprintId: "developer" })]);
		expect((await store.resolve("agent-1"))?.systemPrompt).toBe(DEFAULT_DEVELOPER_PROMPT);
	});

	it("resolves nothing when the profile is gone", async () => {
		expect(await (await storeWith([profile()])).resolve("deleted")).toBeUndefined();
	});

	it("resolves nothing when neither the profile nor an available blueprint has a prompt", async () => {
		const store = await storeWith([profile({ systemPrompt: undefined, blueprintId: "uninstalled-provider" })]);
		expect(await store.resolve("agent-1")).toBeUndefined();
	});
});

describe("agent profile library", () => {
	it("creates, edits and deletes a profile and keeps the result across restarts", async () => {
		const home = await temporaryRoot();
		const store = openStore(home, { createId: () => "created-1" });

		const created = await store.createAgent(agentInput("Writer", { description: "  Drafts docs.  " }));
		expect(created).toMatchObject({ id: "created-1", revision: 1, description: "Drafts docs." });
		// 没有显式勾选时沿用 blueprint 的默认能力。
		expect(created.abilities.selectionMode).toBe("all");

		const edited = await store.updateAgent(created.id, {
			expectedRevision: created.revision,
			name: "Tech Writer",
			description: created.description,
			mentionHandle: "@Writer",
			systemPrompt: "  Speak plainly.  ",
			abilities: { skills: ["docs"], mcpServers: [], plugins: [] },
		});
		expect(edited).toMatchObject({ revision: 2, name: "Tech Writer", mentionHandle: "writer" });
		expect(edited.systemPrompt).toBe("Speak plainly.");
		expect(edited.abilities).toEqual({ selectionMode: "custom", skills: ["docs"], mcpServers: [], plugins: [] });

		// 留空即回到 blueprint 默认；存成空串会让下游的 `?? blueprint` 兜底失效。
		const cleared = await store.updateAgent(edited.id, {
			expectedRevision: edited.revision,
			name: edited.name,
			description: edited.description,
			mentionHandle: edited.mentionHandle,
			systemPrompt: "   ",
			abilities: edited.abilities,
		});
		expect(cleared.systemPrompt).toBeUndefined();
		expect((await openStore(home).list()).find((candidate) => candidate.id === created.id)).toEqual(cleared);

		await expect(store.deleteAgent(created.id, { expectedRevision: edited.revision })).rejects.toThrow(
			"reload before deleting",
		);
		await store.deleteAgent(created.id, { expectedRevision: cleared.revision });
		expect((await openStore(home).list()).some((candidate) => candidate.id === created.id)).toBe(false);
	});

	it("refuses a stale edit", async () => {
		const store = openStore(await temporaryRoot());
		const created = await store.createAgent(agentInput("Writer"));

		await expect(
			store.updateAgent(created.id, {
				expectedRevision: created.revision + 1,
				name: "Stale",
				description: "",
				mentionHandle: created.mentionHandle,
				abilities: created.abilities,
			}),
		).rejects.toThrow("reload before saving");
	});

	it("keeps mention handles unique across the library", async () => {
		const store = openStore(await temporaryRoot());
		const writer = await store.createAgent(agentInput("Writer"));
		const editor = await store.createAgent(agentInput("Editor"));

		await expect(store.createAgent(agentInput("Writer 2", { mentionHandle: "@WRITER" }))).rejects.toThrow(
			"Mention handle already exists: writer",
		);
		await expect(
			store.updateAgent(editor.id, {
				expectedRevision: editor.revision,
				name: editor.name,
				description: editor.description,
				mentionHandle: writer.mentionHandle,
				abilities: editor.abilities,
			}),
		).rejects.toThrow("Mention handle already exists");
		// 插件铺下的档案也占着号。
		await expect(store.createAgent(agentInput("Other", { mentionHandle: "builder" }))).rejects.toThrow(
			"Mention handle already exists",
		);
	});

	it("refuses to edit or delete a profile its provider maintains", async () => {
		const store = openStore(await temporaryRoot());
		const provided = (await store.list()).find((candidate) => candidate.id === PRESET_PROFILE_ID);
		if (!provided) throw new Error("expected the plugin preset to be laid down on first read");

		// 提供方 1:1 维护的档案就地改不动：下一次插件同步会用清单整体重铺它。
		await expect(
			store.updateAgent(provided.id, {
				expectedRevision: provided.revision,
				name: "我改的名字",
				description: provided.description,
				mentionHandle: provided.mentionHandle,
				abilities: provided.abilities,
			}),
		).rejects.toThrow(PROVIDED_RESOURCE_WRITE_ERROR);
		await expect(store.deleteAgent(provided.id, { expectedRevision: provided.revision })).rejects.toThrow(
			PROVIDED_RESOURCE_WRITE_ERROR,
		);
		expect((await store.list()).find((candidate) => candidate.id === provided.id)).toEqual(provided);
	});

	it("serializes concurrent writes without losing either profile", async () => {
		const home = await temporaryRoot();
		const store = openStore(home);

		await Promise.all([store.createAgent(agentInput("Alpha")), store.createAgent(agentInput("Beta"))]);

		const names = (await readStoredDocument(home)).profiles.map((candidate) => candidate.name);
		expect(names).toEqual(expect.arrayContaining(["Alpha", "Beta"]));
	});

	it("does not publish a write that failed to reach disk", async () => {
		const home = await temporaryRoot();
		const store = openStore(home);
		await store.list();
		// A directory where the file should be makes the atomic rename fail.
		await rm(join(home, "agent-profiles", "profiles.json"));
		await mkdir(join(home, "agent-profiles", "profiles.json"));

		await expect(store.createAgent(agentInput("Lost"))).rejects.toThrow();

		expect((await store.list()).some((candidate) => candidate.name === "Lost")).toBe(false);
	});

	it("re-lays the plugin presets on sync and tells subscribers only when something changed", async () => {
		const store = openStore(await temporaryRoot());
		let changes = 0;
		store.onChanged(() => {
			changes += 1;
		});
		await store.list();

		// 插件升级改了预设的名字：注册表先刷新，档案库要跟着重铺。
		agentBlueprintRegistry.replacePluginPresets(
			[{ ...developerPreset, profileName: "Builder v2" }],
			["preset-agent"],
			new Set(["developer"]),
		);
		await expect(store.syncPluginPresets()).resolves.toBe(true);

		expect(changes).toBe(1);
		expect((await store.list()).find((candidate) => candidate.id === PRESET_PROFILE_ID)?.name).toBe("Builder v2");
		await expect(store.syncPluginPresets()).resolves.toBe(false);
		expect(changes).toBe(1);
	});
});

describe("agent profile import from Agent Team configuration", () => {
	it("imports the library profiles once and leaves the Agent Team tree untouched", async () => {
		const fixture = await writeLegacyAgentTeamFixture(await temporaryRoot());
		const masterDirectory = await legacyAgentDirectory(fixture.home, fixture.profiles.master);
		const developerDirectory = await legacyAgentDirectory(fixture.home, fixture.profiles.developer);
		await writeFile(join(masterDirectory, "system-prompt.md"), "You lead with questions.");
		// An old release copied the blueprint default into the file; it is not an override.
		await writeFile(join(developerDirectory, "system-prompt.md"), `${DEFAULT_DEVELOPER_PROMPT}\n`);
		// A retired field left on disk.
		const developerMetadata = JSON.parse(await readFile(join(developerDirectory, "agent.json"), "utf8"));
		await writeFile(
			join(developerDirectory, "agent.json"),
			JSON.stringify({ ...developerMetadata, avatarBackground: "tint:sky" }),
		);
		const before = await snapshotTree(join(fixture.home, "agent-teams"));

		const profiles = await openStore(fixture.home).list();

		const master = profiles.find((candidate) => candidate.id === fixture.profiles.master);
		expect(master).toMatchObject({
			name: "Master",
			description: "Master persona description.",
			mentionHandle: "master",
			revision: 3,
			systemPrompt: "You lead with questions.",
		});
		expect(master).not.toHaveProperty("scope");
		const developer = profiles.find((candidate) => candidate.id === fixture.profiles.developer);
		expect(developer).toMatchObject({ name: "Developer", description: "Developer persona description." });
		expect(developer).not.toHaveProperty("systemPrompt");
		expect(developer).not.toHaveProperty("avatarBackground");
		// The team's private copy stays behind for the Agent Team retirement to archive.
		expect(profiles.some((candidate) => candidate.id === fixture.profiles.auditorCopy)).toBe(false);
		expect(profiles.map((candidate) => candidate.name).sort()).toEqual(
			["Builder", "Developer", "Master", "Researcher"].sort(),
		);
		expect(await snapshotTree(join(fixture.home, "agent-teams"))).toEqual(before);
	});

	it("does not import again once the library file exists, so a deleted profile stays deleted", async () => {
		const fixture = await writeLegacyAgentTeamFixture(await temporaryRoot());
		const first = openStore(fixture.home);
		const developer = (await first.list()).find((candidate) => candidate.id === fixture.profiles.developer);
		if (!developer) throw new Error("expected the developer profile to be imported");
		await first.deleteAgent(developer.id, { expectedRevision: developer.revision });
		// The Team UI could still write the legacy tree until it is removed; nothing there is read again.
		const masterDirectory = await legacyAgentDirectory(fixture.home, fixture.profiles.master);
		await writeFile(join(masterDirectory, "description.md"), "Changed after the import.");

		const reopened = await openStore(fixture.home).list();

		expect(reopened.some((candidate) => candidate.id === developer.id)).toBe(false);
		expect(reopened.find((candidate) => candidate.id === fixture.profiles.master)?.description).toBe(
			"Master persona description.",
		);
	});

	it("skips an unreadable profile directory and imports the rest", async () => {
		const fixture = await writeLegacyAgentTeamFixture(await temporaryRoot());
		await writeFile(
			join(await legacyAgentDirectory(fixture.home, fixture.profiles.master), "agent.json"),
			"{ broken",
		);

		const profiles = await openStore(fixture.home).list();

		expect(profiles.some((candidate) => candidate.id === fixture.profiles.master)).toBe(false);
		expect(profiles.some((candidate) => candidate.id === fixture.profiles.developer)).toBe(true);
	});

	it("drops the host's own old preset profiles when the legacy index never retired them", async () => {
		const fixture = await writeLegacyAgentTeamFixture(await temporaryRoot());
		const retiredMaster = "be72a2d2-5463-4d20-9ac2-3fd78e9fbb2e";
		const directory = join(fixture.home, "agent-teams", "agents", "old-master");
		await mkdir(directory, { recursive: true });
		await writeFile(
			join(directory, "agent.json"),
			JSON.stringify({
				id: retiredMaster,
				revision: 1,
				name: "Old Master",
				mentionHandle: "old-master",
				blueprintId: "master",
				abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
				scope: { kind: "library" },
				createdAt: 1,
				updatedAt: 1,
			}),
		);
		await writeFile(join(directory, "description.md"), "");
		const indexPath = join(fixture.home, "agent-teams", "index.json");
		const { hostPresetsRetired: _retired, ...index } = JSON.parse(await readFile(indexPath, "utf8"));
		await writeFile(
			indexPath,
			JSON.stringify({ ...index, agents: { ...index.agents, [retiredMaster]: "old-master" } }),
		);

		const profiles = await openStore(fixture.home).list();

		expect(profiles.some((candidate) => candidate.id === retiredMaster)).toBe(false);
		expect(profiles.some((candidate) => candidate.id === fixture.profiles.master)).toBe(true);
	});

	it("starts an empty library when there is no Agent Team configuration", async () => {
		const home = await temporaryRoot();

		const profiles = await openStore(home).list();

		expect(profiles.map((candidate) => candidate.id)).toEqual([PRESET_PROFILE_ID]);
		expect((await readStoredDocument(home)).profiles).toHaveLength(1);
	});
});
