import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAssistantMessage } from "@vetta/ai";
import { codingAgentSessionShardPath } from "@vetta/coding-agent/bootstrap";
import { FileConversationRepository } from "@vetta/runtime-node/conversation";
import { legacyStorageKey, memberAssignmentFileName } from "./legacy-agent-team-sources.js";

/**
 * Writes Agent Team data in the shapes released versions left on disk: storage layout v2 under
 * `agent-teams/`, the conversation ownership catalog, coordination and member conversations in the runtime's
 * session shards, and a pre-release sidecar directory. The shapes mirror `agent-team-file-repository.ts`,
 * `conversation-ownership-catalog.ts` and `team-session-service.ts` as they were before the retirement.
 */
export interface LegacyAgentTeamFixture {
	readonly home: string;
	readonly projectPath: string;
	readonly teams: {
		readonly dev: string;
		readonly chinese: string;
		readonly provided: string;
	};
	readonly sessions: {
		/** Per-session Team workspace, with a task still running when the app quit. */
		readonly devSession: FixtureSession;
		/** Shared Team-default workspace, created before per-session workspaces. */
		readonly chineseSession: FixtureSession;
		/** Team session working inside a user project. */
		readonly projectSession: FixtureSession;
		/** Pre-release sidecar whose schema-v1 events were never loaded into the coordination conversation. */
		readonly sidecarWithConversation: FixtureSession;
		/** Pre-release sidecar that never got a coordination conversation. */
		readonly sidecarOnly: { readonly id: string };
	};
	readonly profiles: { readonly master: string; readonly developer: string; readonly auditorCopy: string };
}

export interface FixtureSession {
	readonly id: string;
	readonly title: string;
	readonly cwd: string;
	readonly coordinationPath: string;
	readonly memberPaths: readonly string[];
}

const T0 = Date.UTC(2026, 9, 1);

export async function writeLegacyAgentTeamFixture(root: string): Promise<LegacyAgentTeamFixture> {
	const home = join(root, ".vetta");
	const agentDir = join(home, "agent");
	const configRoot = join(home, "agent-teams");
	const projectPath = join(root, "projects", "shop");
	await mkdir(projectPath, { recursive: true });

	const profiles = {
		master: "3c9b7d14-62a8-4f05-8e73-2d4a1b6c9e07",
		developer: "5e2a8f36-91c4-4d70-b18a-6f3c0d92a5b8",
		auditorCopy: "6d0f4b81-3c27-4e95-a760-2b8d14f9c063",
		provided: "9b4c1e58-7a02-4836-95df-8c1e6a30b742",
	};
	const teams = {
		dev: "2b1a7c5e-0f43-4d1b-9a8e-5c6d7e8f9a01",
		chinese: "7d4e2f10-3a5b-4c6d-8e9f-0a1b2c3d4e5f",
		provided: "c0ffee00-1111-4222-8333-444455556666",
	};

	const agentDirectories: Record<string, string> = {};
	const writeAgent = async (
		id: string,
		name: string,
		handle: string,
		extra: { readonly scope?: unknown; readonly systemPrompt?: string; readonly source?: unknown } = {},
	) => {
		const directory = legacyStorageKey(name, id);
		agentDirectories[id] = directory;
		const path = join(configRoot, "agents", directory);
		await mkdir(path, { recursive: true });
		await writeFile(
			join(path, "agent.json"),
			JSON.stringify({
				id,
				revision: 3,
				name,
				mentionHandle: handle,
				blueprintId: handle,
				abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
				scope: extra.scope ?? { kind: "library" },
				...(extra.source ? { source: extra.source } : {}),
				createdAt: T0,
				updatedAt: T0,
			}),
		);
		await writeFile(join(path, "description.md"), `${name} persona description.`);
		if (extra.systemPrompt) await writeFile(join(path, "system-prompt.md"), extra.systemPrompt);
	};
	await writeAgent(profiles.master, "Master", "master");
	await writeAgent(profiles.developer, "Developer", "developer");
	await writeAgent(profiles.auditorCopy, "Auditor (Dev Team)", "dev-auditor", {
		scope: { kind: "team", teamId: teams.dev },
		systemPrompt: "You red-team every change before it ships.",
	});
	await writeAgent(profiles.provided, "Researcher", "researcher", {
		source: { kind: "plugin", pluginId: "preset-agent", nameKey: "agent.researcher.name" },
	});

	const teamDirectories: Record<string, string> = {};
	const writeTeam = async (
		id: string,
		name: string,
		description: string,
		members: ReadonlyArray<{
			readonly id: string;
			readonly handle: string;
			readonly profileId: string;
			readonly binding?: "reference" | "copy";
			readonly responsibility?: string;
			readonly instructions?: string;
		}>,
		source?: unknown,
	) => {
		const directory = legacyStorageKey(name, id);
		teamDirectories[id] = directory;
		const path = join(configRoot, "teams", directory);
		await mkdir(join(path, "members"), { recursive: true });
		await writeFile(
			join(path, "team.json"),
			JSON.stringify({
				maxAutomaticRetries: 2,
				id,
				revision: 4,
				name,
				leaderMemberId: members[0]?.id,
				members: members.map((member) => ({
					id: member.id,
					handle: member.handle,
					binding: { kind: member.binding ?? "reference", agentProfileId: member.profileId },
					...(member.responsibility ? { assignment: { responsibility: member.responsibility } } : {}),
				})),
				orchestrationPolicyId: "leader-delegates-v1",
				contextPolicyId: "public-results-v1",
				...(source ? { source } : {}),
				createdAt: T0,
				updatedAt: T0,
			}),
		);
		await writeFile(join(path, "description.md"), description);
		for (const member of members) {
			if (!member.instructions) continue;
			await writeFile(
				join(path, "members", memberAssignmentFileName(member.id, member.handle)),
				member.instructions,
			);
		}
	};
	await writeTeam(teams.dev, "Dev Team", "Ships product changes end to end.", [
		{
			id: "member-lead",
			handle: "lead",
			profileId: profiles.master,
			responsibility: "Plans the work and accepts results.",
			instructions: "Always ask the auditor before declaring done.",
		},
		{
			id: "member-dev",
			handle: "dev",
			profileId: profiles.developer,
			responsibility: "Implements and self-verifies.",
			instructions: "Run the unit tests after every change.",
		},
		{ id: "member-audit", handle: "audit", profileId: profiles.auditorCopy, binding: "copy" },
	]);
	await writeTeam(teams.chinese, "增长小组", "负责内容与增长。", [
		{ id: "member-cn-lead", handle: "lead", profileId: profiles.master },
		{ id: "member-cn-research", handle: "research", profileId: profiles.provided },
	]);
	await writeTeam(
		teams.provided,
		"Planning Team",
		"Plans products.",
		[{ id: "member-plan-lead", handle: "master", profileId: profiles.master }],
		{ kind: "plugin", pluginId: "preset-agent", nameKey: "team.planning.name" },
	);
	await writeFile(
		join(configRoot, "index.json"),
		JSON.stringify({
			schemaVersion: 1,
			revision: 12,
			layoutVersion: 2,
			hostPresetsRetired: true,
			teams: teamDirectories,
			agents: agentDirectories,
		}),
	);
	await writeFile(join(configRoot, ".initialized"), "1\n");
	await writeFile(join(configRoot, "member-model-preferences.json"), JSON.stringify({ schemaVersion: 1, teams: {} }));

	const ownership: unknown[] = [];
	const createConversation = async (
		cwd: string,
		sessionId: string,
		build: (repository: FileConversationRepository) => Promise<void>,
	): Promise<string> => {
		const repository = new FileConversationRepository({ rootDir: codingAgentSessionShardPath(cwd, agentDir) });
		try {
			await repository.create({ sessionId, createdAt: T0, cwd });
			await build(repository);
			return repository.resolveConversationPath(sessionId);
		} finally {
			await repository.close();
		}
	};
	/** Messages need the document revision they extend; metadata appends do not. */
	const execute = async (
		repository: FileConversationRepository,
		sessionId: string,
		command: Parameters<FileConversationRepository["execute"]>[2],
	) => {
		const revision = command.type === "message.append" ? (await repository.readDocument(sessionId)).revision : null;
		await repository.execute(sessionId, revision, command);
	};
	const userMessage = (id: string, text: string) => ({
		type: "message.append" as const,
		record: {
			kind: "user" as const,
			id,
			turnId: `turn-${id}`,
			timestamp: T0 + 1,
			author: { kind: "user" as const, id: "local-user" },
			message: { role: "user" as const, content: text, timestamp: T0 + 1 },
		},
	});
	const agentMessage = (id: string, memberId: string, text: string) => ({
		type: "message.append" as const,
		record: {
			kind: "agent" as const,
			id,
			turnId: `turn-${id}`,
			timestamp: T0 + 2,
			author: { kind: "agent" as const, id: memberId },
			message: {
				...createAssistantMessage(
					{ api: "openai-completions", provider: "openai", model: "gpt" },
					{ timestamp: T0 + 2 },
				),
				content: [{ type: "text" as const, text }],
			},
		},
	});
	const custom = (entryId: string, customType: string, data: unknown) => ({
		type: "custom.append" as const,
		entryId,
		customType,
		data,
		timestamp: new Date(T0 + 3).toISOString(),
	});

	const writeTeamSession = async (input: {
		readonly id: string;
		readonly teamId: string;
		readonly title: string;
		readonly cwd: string;
		readonly workspaceKind: "team-default" | "session" | "project";
		readonly memberIds: readonly string[];
		readonly runningWork?: boolean;
		readonly conversationName?: string;
	}): Promise<FixtureSession> => {
		const memberRuntime: Record<string, unknown> = {};
		const memberPaths: string[] = [];
		for (const memberId of input.memberIds) {
			const memberSessionId = `${input.id}-${memberId}`;
			const path = await createConversation(input.cwd, memberSessionId, async (repository) => {
				await execute(repository, memberSessionId, userMessage(`${memberSessionId}-u`, "Private brief"));
				await execute(
					repository,
					memberSessionId,
					agentMessage(`${memberSessionId}-a`, memberId, "Private work log"),
				);
			});
			memberPaths.push(path);
			memberRuntime[memberId] = {
				sessionId: memberSessionId,
				sessionPath: path,
				agentProfileId: profiles.master,
				agentProfileRevision: 3,
				deliveredEventIds: [],
			};
		}
		const coordinationPath = await createConversation(input.cwd, input.id, async (repository) => {
			const leaderId = input.memberIds[0] ?? "lead";
			await execute(repository, input.id, userMessage(`${input.id}-u1`, `Please handle: ${input.title}`));
			await execute(repository, input.id, agentMessage(`${input.id}-a1`, leaderId, "Plan: split the work."));
			await execute(
				repository,
				input.id,
				custom(`${input.id}-binding`, "agent-team.binding.v1", {
					customType: "agent-team.binding.v1",
					teamId: input.teamId,
					teamRevision: 4,
					coordinationConversationId: input.id,
					participants: input.memberIds.map((participantId, index) => ({
						participantId,
						conversationId: `${input.id}-${participantId}`,
						role: index === 0 ? "leader" : "member",
					})),
				}),
			);
			if (input.runningWork) {
				await execute(
					repository,
					input.id,
					custom(`${input.id}-work`, "agent-team.work-item.v1", {
						id: `work:${input.id}`,
						requestTurnId: `turn-${input.id}-u1`,
						createdByParticipantId: leaderId,
						assignedToParticipantId: input.memberIds[1] ?? leaderId,
						objective: "Implement the change",
						contextEntryIds: [`${input.id}-u1`],
						state: "running",
						createdAt: T0 + 3,
						updatedAt: T0 + 3,
						revision: 1,
					}),
				);
			}
			await execute(
				repository,
				input.id,
				custom(`${input.id}-state`, "agent-team.session-state.v1", {
					customType: "agent-team.session-state.v1",
					session: {
						schemaVersion: 1,
						revision: 5,
						id: input.id,
						teamId: input.teamId,
						workspaceId: input.workspaceKind === "project" ? input.cwd : `agent-team:${input.teamId}`,
						workspaceKind: input.workspaceKind,
						executionMode: "full-access",
						teamRevision: 4,
						...(input.title ? { title: input.title } : {}),
						name: "Team",
						cwd: input.cwd,
						leaderMemberId: input.memberIds[0],
						activeMemberIds: input.memberIds,
						memberHandles: Object.fromEntries(input.memberIds.map((memberId) => [memberId, memberId])),
						createdAt: T0,
						updatedAt: T0 + 3,
						coordinationRuntime: {
							sessionId: input.id,
							sessionPath: join(
								codingAgentSessionShardPath(input.cwd, agentDir),
								`${Buffer.from(input.id, "utf8").toString("base64url")}.conversation.jsonl`,
							),
						},
						runtimeStatus: "ready",
						events: [],
						memberRuntime,
					},
				}),
			);
			if (input.conversationName) {
				await execute(repository, input.id, { type: "session.name.set", name: input.conversationName });
			}
		});
		const common = {
			title: input.title,
			createdAt: T0,
			updatedAt: T0 + 3,
			workspaceKind: input.workspaceKind,
			workspaceId: input.workspaceKind === "project" ? input.cwd : `agent-team:${input.teamId}`,
			cwd: input.cwd,
		};
		ownership.push({
			...common,
			sessionPath: coordinationPath,
			owner: { kind: "agent-team", teamId: input.teamId, teamSessionId: input.id, role: "coordination" },
		});
		for (const sessionPath of memberPaths) {
			ownership.push({
				...common,
				sessionPath,
				owner: { kind: "agent-team", teamId: input.teamId, teamSessionId: input.id, role: "member" },
			});
		}
		return { id: input.id, title: input.title, cwd: input.cwd, coordinationPath, memberPaths };
	};

	const devCwd = join(configRoot, "session-workspaces", teamDirectories[teams.dev] ?? "", "dev-session");
	await mkdir(devCwd, { recursive: true });
	await writeFile(join(devCwd, "draft.md"), "work in progress");
	const devSession = await writeTeamSession({
		id: "dev-session",
		teamId: teams.dev,
		title: "Fix the login bug",
		cwd: devCwd,
		workspaceKind: "session",
		memberIds: ["member-lead", "member-dev"],
		runningWork: true,
		conversationName: "Fix the login bug",
	});

	const chineseCwd = join(configRoot, "workspaces", teamDirectories[teams.chinese] ?? "");
	await mkdir(chineseCwd, { recursive: true });
	await writeFile(join(chineseCwd, "notes.md"), "共享笔记");
	const chineseSession = await writeTeamSession({
		id: "chinese-session",
		teamId: teams.chinese,
		title: "",
		cwd: chineseCwd,
		workspaceKind: "team-default",
		memberIds: ["member-cn-lead", "member-cn-research"],
	});

	const projectSession = await writeTeamSession({
		id: "project-session",
		teamId: teams.provided,
		title: "Plan the checkout redesign",
		cwd: projectPath,
		workspaceKind: "project",
		memberIds: ["member-plan-lead"],
	});

	await writeFile(
		join(home, "conversation-ownership.v1.json"),
		JSON.stringify({ schemaVersion: 1, records: ownership }),
	);

	// Pre-release sidecars: `desktop-app/agent-teams/sessions/<id>.json`, schema-v1 events kept in the document.
	const sidecarRoot = join(home, "desktop-app", "agent-teams", "sessions");
	await mkdir(sidecarRoot, { recursive: true });
	const sidecarCwd = join(configRoot, "workspaces", teamDirectories[teams.dev] ?? "");
	await mkdir(sidecarCwd, { recursive: true });
	const sidecarLeadPath = await createConversation(sidecarCwd, "sidecar-a-member-lead", async () => undefined);
	const sidecarMemberPath = await createConversation(sidecarCwd, "sidecar-a-member-dev", async () => undefined);
	const sidecarCoordination = await createConversation(sidecarCwd, "sidecar-a", async () => undefined);
	const sidecarEvents = (id: string) => [
		{
			type: "user-message",
			id: `${id}-e1`,
			requestId: `${id}-r1`,
			text: "Old question",
			targetMemberIds: ["member-dev"],
			timestamp: T0 + 10,
		},
		{
			type: "member-delegation",
			id: `${id}-e2`,
			requestId: `${id}-r1`,
			sourceMemberId: "member-lead",
			targetMemberId: "member-dev",
			objective: "Look into it",
			timestamp: T0 + 11,
		},
		{
			type: "member-result",
			id: `${id}-e3`,
			requestId: `${id}-r1`,
			memberId: "member-dev",
			sourceTurnId: "turn-x",
			text: "Old answer",
			timestamp: T0 + 12,
		},
	];
	const sidecar = (id: string, coordination: string | undefined, members: Record<string, string>) => ({
		schemaVersion: 1,
		revision: 2,
		id,
		teamId: teams.dev,
		title: `Sidecar ${id}`,
		name: "Dev Team",
		cwd: sidecarCwd,
		leaderMemberId: "member-lead",
		activeMemberIds: ["member-lead", "member-dev"],
		memberHandles: { "member-lead": "lead", "member-dev": "dev" },
		// A sidecar that never got its runtimes was still preparing when the pre-release build stopped.
		...(Object.keys(members).length < 2 ? { runtimeStatus: "preparing" } : {}),
		createdAt: T0 + 10,
		updatedAt: T0 + 12,
		...(coordination ? { coordinationRuntime: { sessionId: id, sessionPath: coordination } } : {}),
		events: sidecarEvents(id),
		memberRuntime: Object.fromEntries(
			Object.entries(members).map(([memberId, sessionPath]) => [
				memberId,
				{ sessionId: `${id}-${memberId}`, sessionPath, agentProfileRevision: 1, deliveredEventIds: [] },
			]),
		),
	});
	await writeFile(
		join(sidecarRoot, "sidecar-a.json"),
		JSON.stringify(
			sidecar("sidecar-a", sidecarCoordination, {
				"member-lead": sidecarLeadPath,
				"member-dev": sidecarMemberPath,
			}),
		),
	);
	await writeFile(join(sidecarRoot, "sidecar-b.json"), JSON.stringify(sidecar("sidecar-b", undefined, {})));
	await writeFile(join(sidecarRoot, "broken.json"), "{ not json");

	return {
		home,
		projectPath,
		teams,
		sessions: {
			devSession,
			chineseSession,
			projectSession,
			sidecarWithConversation: {
				id: "sidecar-a",
				title: "Sidecar sidecar-a",
				cwd: sidecarCwd,
				coordinationPath: sidecarCoordination,
				memberPaths: [sidecarLeadPath, sidecarMemberPath],
			},
			sidecarOnly: { id: "sidecar-b" },
		},
		profiles: { master: profiles.master, developer: profiles.developer, auditorCopy: profiles.auditorCopy },
	};
}
