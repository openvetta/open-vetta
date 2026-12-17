import {
	type AgentProfile,
	type AgentTeamDocument,
	createAgentTeamFixture,
	INITIAL_AGENT_PROFILES,
} from "@vetta/agent-team";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PROVIDED_RESOURCE_WRITE_ERROR } from "../agent-profiles/agent-profile-store.js";
import type { AgentTeamConfigRepository } from "./agent-team-config-repository.js";
import { AgentTeamStore } from "./agent-team-store.js";
import { registerPresetPluginBlueprints } from "./preset-plugin-blueprints.testing.js";

vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

class MemoryRepository implements AgentTeamConfigRepository {
	document: AgentTeamDocument = createAgentTeamFixture();
	writes = 0;
	failNextWrite = false;

	async read(): Promise<AgentTeamDocument> {
		return structuredClone(this.document);
	}

	async write(document: AgentTeamDocument): Promise<void> {
		this.writes += 1;
		if (this.failNextWrite) {
			this.failNextWrite = false;
			throw new Error("disk full");
		}
		await Promise.resolve();
		this.document = structuredClone(document);
	}
}

function createIdSequence(): () => string {
	let value = 0;
	return () => `id-${++value}`;
}

function openStores(repository: AgentTeamConfigRepository) {
	return { store: new AgentTeamStore({ repository, createId: createIdSequence(), now: () => 10 }) };
}

/** A library profile already in the Team configuration, as the agent library wrote it before it moved out. */
function addLibraryAgent(repository: MemoryRepository, name: string): AgentProfile {
	const agent: AgentProfile = {
		id: `library-${name.toLocaleLowerCase("en-US")}`,
		revision: 1,
		name,
		description: "",
		mentionHandle: name.toLocaleLowerCase("en-US"),
		blueprintId: "builder",
		abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		scope: { kind: "library" },
		createdAt: 1,
		updatedAt: 1,
	};
	repository.document = { ...repository.document, agents: [...repository.document.agents, agent] };
	return agent;
}

describe("AgentTeamStore plugin preset sync", () => {
	beforeEach(() => registerPresetPluginBlueprints());

	it("applies the plugin presets to the loaded configuration and tells subscribers", async () => {
		const repository = new MemoryRepository();
		const { store } = openStores(repository);
		const applied = vi.fn();
		store.onPluginPresetsApplied(applied);
		await store.read();

		// 插件装卸与热重载走的就是这一趟：不重铺，用户看到的还是内存里那份旧配置。
		await expect(store.syncPluginPresets()).resolves.toBe(true);

		expect(applied).toHaveBeenCalledTimes(1);
		const document = await store.read();
		expect(document.teams.some((team) => team.source?.pluginId === "preset-agent")).toBe(true);
		expect(applied.mock.calls[0]?.[0]).toBe(document);
		// 已经对齐之后再同步一次不写盘，也不再叫醒订阅者。
		const writes = repository.writes;
		await expect(store.syncPluginPresets()).resolves.toBe(false);
		expect(repository.writes).toBe(writes);
		expect(applied).toHaveBeenCalledTimes(1);
	});
});

describe("AgentTeamStore transaction boundary", () => {
	// master / developer / researcher 的人设住在「预设智能体」插件里，装机档案要靠它解析。
	beforeEach(() => registerPresetPluginBlueprints());

	it("persists recovery configuration through create, update and reload", async () => {
		const repository = new MemoryRepository();
		const profile = addLibraryAgent(repository, "Recovery");
		const { store } = openStores(repository);
		const team = await store.createTeam({
			name: "Recovery Team",
			maxAutomaticRetries: 0,
			members: [{ agentProfileId: profile.id, handle: "recovery", bindingKind: "reference", leader: true }],
		});
		expect(team.maxAutomaticRetries).toBe(0);
		const updated = await store.updateTeam(team.id, {
			expectedRevision: team.revision,
			name: team.name,
			description: "",
			maxAutomaticRetries: 4,
			members: [{ kind: "existing", memberId: team.members[0]!.id, leader: true }],
		});
		expect(updated.maxAutomaticRetries).toBe(4);
		const restored = new AgentTeamStore({ repository });
		expect((await restored.read()).teams.find((item) => item.id === team.id)?.maxAutomaticRetries).toBe(4);
	});

	it("keeps a member assignment across unrelated team edits and clears it on demand", async () => {
		const repository = new MemoryRepository();
		const { store } = openStores(repository);
		const document = await store.read();
		const team = document.teams[0];
		if (!team) throw new Error("Expected an initial team");
		const memberId = team.members[0]?.id;
		if (!memberId) throw new Error("Expected a team member");

		const assigned = await store.updateTeam(team.id, {
			expectedRevision: team.revision,
			name: team.name,
			description: team.description,
			members: team.members.map((member) => ({
				kind: "existing" as const,
				memberId: member.id,
				leader: member.id === team.leaderMemberId,
				...(member.id === memberId
					? { assignment: { responsibility: "  Owns the release checklist.  ", instructions: "   " } }
					: {}),
			})),
		});
		// 空白折算成缺省，非空去掉首尾空格。
		expect(assigned.members[0]?.assignment).toEqual({ responsibility: "Owns the release checklist." });

		const renamed = await store.updateTeam(assigned.id, {
			expectedRevision: assigned.revision,
			name: "Renamed team",
			description: assigned.description,
			members: assigned.members.map((member) => ({
				kind: "existing" as const,
				memberId: member.id,
				leader: member.id === assigned.leaderMemberId,
			})),
		});
		// 输入不带 assignment 表示「本次没碰任务书」，不能被静默清空。
		expect(renamed.members[0]?.assignment).toEqual({ responsibility: "Owns the release checklist." });

		const cleared = await store.updateTeam(renamed.id, {
			expectedRevision: renamed.revision,
			name: renamed.name,
			description: renamed.description,
			members: renamed.members.map((member) => ({
				kind: "existing" as const,
				memberId: member.id,
				leader: member.id === renamed.leaderMemberId,
				assignment: { responsibility: "", instructions: "" },
			})),
		});
		expect(cleared.members[0]?.assignment).toBeUndefined();
	});

	it("refuses to edit or delete a team that a provider owns", async () => {
		const repository = new MemoryRepository();
		const document = repository.document;
		const team = document.teams[0]!;
		repository.document = {
			...document,
			teams: document.teams.map((candidate) =>
				candidate.id === team.id
					? { ...candidate, source: { kind: "plugin" as const, pluginId: "preset-agent" } }
					: candidate,
			),
		};
		const { store } = openStores(repository);

		// 提供方 1:1 维护的资源就地改不动：下一次插件同步会用清单整体重铺它。
		await expect(
			store.updateTeam(team.id, {
				expectedRevision: team.revision,
				name: "我改的队名",
				description: team.description,
				members: team.members.map((member) => ({
					kind: "existing" as const,
					memberId: member.id,
					leader: member.id === team.leaderMemberId,
				})),
			}),
		).rejects.toThrow(PROVIDED_RESOURCE_WRITE_ERROR);
		await expect(store.deleteTeam(team.id, { expectedRevision: team.revision })).rejects.toThrow(
			PROVIDED_RESOURCE_WRITE_ERROR,
		);

		expect((await store.read()).teams.find((candidate) => candidate.id === team.id)?.name).toBe(team.name);
	});

	it("updates a team roster atomically and transfers responsibility", async () => {
		const repository = new MemoryRepository();
		const first = addLibraryAgent(repository, "First");
		const second = addLibraryAgent(repository, "Second");
		const { store } = openStores(repository);
		const team = await store.createTeam({
			name: "Team",
			members: [
				{
					agentProfileId: first.id,
					handle: first.mentionHandle,
					bindingKind: "reference",
					leader: true,
				},
			],
		});

		const updated = await store.updateTeam(team.id, {
			expectedRevision: team.revision,
			name: team.name,
			description: team.description,
			members: [
				{
					kind: "new",
					agentProfileId: second.id,
					bindingKind: "reference",
					leader: true,
				},
			],
		});

		expect(updated.members).toHaveLength(1);
		expect(updated.members[0]?.binding.agentProfileId).toBe(second.id);
		expect(updated.leaderMemberId).toBe(updated.members[0]?.id);
	});

	it("turns a copied initial profile into an independently editable profile", async () => {
		const repository = new MemoryRepository();
		const { store } = openStores(repository);
		const source = INITIAL_AGENT_PROFILES[0];
		if (!source) throw new Error("Expected an initial Agent profile");

		const team = await store.createTeam({
			name: "Copy team",
			members: [
				{
					agentProfileId: source.id,
					handle: "copy-leader",
					bindingKind: "copy",
					leader: true,
				},
			],
		});
		const copiedMember = team.members[0];
		if (!copiedMember) throw new Error("Expected a copied team member");
		const copiedId = copiedMember.binding.agentProfileId;
		const copied = (await store.read()).agents.find((agent) => agent.id === copiedId);

		expect(copied).toMatchObject({ scope: { kind: "team", teamId: team.id } });
	});
});
