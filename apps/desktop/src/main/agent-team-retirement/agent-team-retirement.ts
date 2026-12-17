import { createHash } from "node:crypto";
import { cp, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createAssistantMessage } from "@vetta/ai";
import type { ConversationMessageRecord } from "@vetta/runtime-core/conversation";
import { FileConversationRepository, resolveSessionIdFromPath } from "@vetta/runtime-node/conversation";
import { atomicWriteFileAsync } from "@vetta/toolkit/atomic-write";
import {
	type AgentTeamRetirementReport,
	readAgentTeamRetirementReport,
	writeAgentTeamRetirementReport,
} from "./agent-team-retirement-report.js";
import {
	type AgentTeamRetirementPaths,
	agentTeamRetirementPaths,
	isMissing,
	isRecord,
	type LegacyAgentTeamSources,
	type LegacySourceLog,
	type LegacyTeamDefinition,
	type LegacyTeamSession,
	legacyStorageKey,
	locateCoordinationConversation,
	pathExists,
	readConversationDocument,
	readLegacyAgentTeamSources,
} from "./legacy-agent-team-sources.js";
import { RETIRED_TEAM_SKILL_MARKER, renderTeamSkill, teamSkillBaseName, teamSkillCandidateName } from "./team-skill.js";

const LEGACY_EVENTS_MARKER = "agent-team.legacy-events-migration.v1";
const TITLE_PREFIXES = { zh: "[团队] ", en: "[Team] " } as const;

export interface AgentTeamRetirementLog extends LegacySourceLog {
	info(message: string, data?: Record<string, unknown>): void;
}

export interface AgentTeamRetirementOptions {
	readonly vettaHome: string;
	/** Language of the title prefix written into converted conversations. */
	readonly language: keyof typeof TITLE_PREFIXES;
	readonly now?: () => number;
	readonly log?: AgentTeamRetirementLog;
}

/**
 * Retires Agent Team data in one pass (ADR-0184):
 *
 * 1. Each Team session's coordination conversation becomes an ordinary conversation titled "[Team] …". One that
 *    lived in a Team-owned workspace moves, with its workspace, into the chat area so the sidebar lists it.
 * 2. Member execution records move to `archive/agent-team/<session>/members/`; nothing hides them any more.
 * 3. Each user Team becomes a skill in the user skill directory.
 * 4. Work that was running is not resumed: it simply is not continued.
 * 5. A report records the counts for a one-time notice.
 *
 * Every step derives from what is on disk, so a run that stopped anywhere converges when run again, and a
 * completed run leaves nothing to find: the Team inputs are moved into the archive last. Nothing is deleted.
 *
 * Returns the report when Team data was found (now or by an earlier run), undefined otherwise.
 */
export async function retireAgentTeams(
	options: AgentTeamRetirementOptions,
): Promise<AgentTeamRetirementReport | undefined> {
	const paths = agentTeamRetirementPaths(options.vettaHome);
	const log = options.log ?? silentLog;
	const now = options.now ?? Date.now;
	const inputs = await presentInputs(paths);
	if (inputs.length === 0) return readAgentTeamRetirementReport(paths.archiveRoot);

	const sources = await readLegacyAgentTeamSources(paths, log);
	const teamNames = new Map(sources.teams.map((team) => [team.id, team.name]));
	let conversations = 0;
	for (const session of sources.sessions) {
		const converted = await retireTeamSession(session, teamNames.get(session.teamId), paths, options.language, log);
		if (converted) conversations += 1;
	}
	const skills: string[] = [];
	for (const team of sources.teams) {
		if (team.provided || team.members.length === 0) continue;
		skills.push(await writeTeamSkill(team, sources, paths));
	}

	// The counts are taken while every input is still present. A rerun after a crash below finds the report and
	// keeps it rather than recounting a half-archived tree.
	if (!(await readAgentTeamRetirementReport(paths.archiveRoot))) {
		await writeAgentTeamRetirementReport(paths.archiveRoot, {
			schemaVersion: 1,
			completedAt: now(),
			convertedTeams: skills.length,
			convertedConversations: conversations,
			skills,
			archivePath: paths.archiveRoot,
			noticePending: true,
		});
	}
	for (const input of inputs) await moveIntoArchive(input, paths.archiveRoot);
	log.info("agent team data retired", { teams: skills.length, conversations, archivePath: paths.archiveRoot });
	return readAgentTeamRetirementReport(paths.archiveRoot);
}

/** The Team inputs, in the order they are archived: the index of sessions goes last so a rerun still finds them. */
async function presentInputs(paths: AgentTeamRetirementPaths): Promise<readonly string[]> {
	const candidates = [paths.configRoot, paths.sidecarRoot, paths.ownershipCatalog];
	const present: string[] = [];
	for (const candidate of candidates) if (await pathExists(candidate)) present.push(candidate);
	return present;
}

async function retireTeamSession(
	session: LegacyTeamSession,
	teamName: string | undefined,
	paths: AgentTeamRetirementPaths,
	language: AgentTeamRetirementOptions["language"],
	log: AgentTeamRetirementLog,
): Promise<boolean> {
	const title = session.title || teamName || session.id;
	const archiveDirectory = join(paths.archiveRoot, legacyStorageKey(title, session.id));
	for (const memberPath of session.memberPaths) {
		await moveConversationFile(memberPath, join(archiveDirectory, "members"));
	}

	let coordination = session.coordinationPath
		? await locateCoordinationConversation(session.coordinationPath, paths)
		: undefined;
	if (!coordination && session.legacyEvents.length > 0) {
		coordination = await createConversationForSidecar(session, paths);
	}
	await writeArchiveManifest(archiveDirectory, session, title, coordination);
	if (!coordination) return false;

	coordination = await moveIntoChatArea(coordination, paths);
	await importLegacyEvents(coordination, session, log);
	await prefixTitle(coordination, `${TITLE_PREFIXES[language]}${title}`, Object.values(TITLE_PREFIXES), log);
	return true;
}

/**
 * A conversation whose working directory was a Team workspace moves into the chat area: the workspace becomes
 * a chat workspace and the file joins the chat session directory, which the sidebar lists. Project
 * conversations already live in their project's session directory and stay put.
 */
async function moveIntoChatArea(path: string, paths: AgentTeamRetirementPaths): Promise<string> {
	const cwd = await readHeaderCwd(path);
	if (cwd && isWithin(paths.configRoot, cwd)) {
		const target = join(paths.conversationCwd, deterministicUuid(`agent-team-workspace:${resolve(cwd)}`));
		if ((await pathExists(cwd)) && !(await pathExists(target))) await movePath(cwd, target);
		else await mkdir(target, { recursive: true });
		await rewriteHeaderCwd(path, target);
	}
	const finalCwd = (await readHeaderCwd(path)) ?? "";
	if (!isWithin(paths.conversationCwd, finalCwd) || isWithin(paths.conversationSessionDir, path)) return path;
	return moveConversationFile(path, paths.conversationSessionDir);
}

/** A pre-release sidecar with no coordination conversation gets one, with the sidecar session's id. */
async function createConversationForSidecar(
	session: LegacyTeamSession,
	paths: AgentTeamRetirementPaths,
): Promise<string> {
	const cwd = join(paths.conversationCwd, deterministicUuid(`agent-team-session:${session.id}`));
	await mkdir(cwd, { recursive: true });
	await mkdir(paths.conversationSessionDir, { recursive: true });
	const repository = new FileConversationRepository({ rootDir: paths.conversationSessionDir });
	try {
		const path = repository.resolveConversationPath(session.id);
		if (!(await pathExists(path))) {
			await repository.create({ sessionId: session.id, createdAt: session.createdAt, cwd });
		}
		return path;
	} finally {
		await repository.close();
	}
}

/** Imports schema-v1 sidecar events that were never loaded into the coordination conversation. */
async function importLegacyEvents(
	path: string,
	session: LegacyTeamSession,
	log: AgentTeamRetirementLog,
): Promise<void> {
	if (session.legacyEvents.length === 0) return;
	const document = await readConversationDocument(path, log);
	if (!document) return;
	const imported = document.entries.some(
		(entry) =>
			entry.type === "custom" &&
			entry.customType === LEGACY_EVENTS_MARKER &&
			isRecord(entry.data) &&
			entry.data.teamSessionId === session.id,
	);
	if (imported) return;
	const existingIds = new Set(document.entries.map((entry) => entry.id));
	await withConversation(path, async (repository, sessionId) => {
		let revision = (await repository.readDocument(sessionId)).revision;
		for (const event of session.legacyEvents) {
			if (existingIds.has(event.id)) continue;
			const result = await repository.execute(sessionId, revision, {
				type: "message.append",
				record: legacyMessage(event, session),
			});
			revision = result.document.revision;
		}
		await repository.execute(sessionId, null, {
			type: "custom.append",
			entryId: `${LEGACY_EVENTS_MARKER}:${session.id}`,
			customType: LEGACY_EVENTS_MARKER,
			data: { teamSessionId: session.id, migratedEventIds: session.legacyEvents.map((event) => event.id) },
			timestamp: new Date(session.legacyEvents.at(-1)?.timestamp ?? session.createdAt).toISOString(),
		});
	});
}

function legacyMessage(
	event: LegacyTeamSession["legacyEvents"][number],
	session: LegacyTeamSession,
): ConversationMessageRecord {
	if (event.type === "user-message") {
		return {
			kind: "user",
			id: event.id,
			turnId: event.requestId,
			timestamp: event.timestamp,
			author: { kind: "user", id: "local-user" },
			message: { role: "user", content: event.text, timestamp: event.timestamp },
			...(event.attachments ? { attachments: [...event.attachments] } : {}),
		};
	}
	const agentId = session.memberProfileIds[event.memberId];
	return {
		kind: "agent",
		id: event.id,
		turnId: event.requestId,
		timestamp: event.timestamp,
		author: { kind: "agent", id: event.memberId, ...(agentId ? { agentId } : {}) },
		message: {
			...createAssistantMessage(
				{ api: "agent-team-legacy", provider: "agent-team-legacy", model: "legacy-result" },
				{ timestamp: event.timestamp },
			),
			content: [{ type: "text", text: event.text }],
		},
	};
}

async function prefixTitle(
	path: string,
	title: string,
	knownPrefixes: readonly string[],
	log: AgentTeamRetirementLog,
): Promise<void> {
	const document = await readConversationDocument(path, log);
	if (!document) return;
	if (document.name && knownPrefixes.some((prefix) => document.name?.startsWith(prefix))) return;
	await withConversation(path, (repository, sessionId) =>
		repository.execute(sessionId, null, { type: "session.name.set", name: title }),
	);
}

async function withConversation(
	path: string,
	operation: (repository: FileConversationRepository, sessionId: string) => Promise<unknown>,
): Promise<void> {
	const sessionId = resolveSessionIdFromPath(dirname(path), path);
	if (!sessionId) return;
	const repository = new FileConversationRepository({ rootDir: dirname(path) });
	try {
		await operation(repository, sessionId);
	} finally {
		await repository.close();
	}
}

async function writeTeamSkill(
	team: LegacyTeamDefinition,
	sources: LegacyAgentTeamSources,
	paths: AgentTeamRetirementPaths,
): Promise<string> {
	const base = teamSkillBaseName(team);
	for (let attempt = 0; ; attempt += 1) {
		const name = teamSkillCandidateName(base, attempt);
		const file = join(paths.skillsRoot, name, "SKILL.md");
		const existing = await readOptionalText(file);
		if (existing !== undefined) {
			if (existing.includes(`${RETIRED_TEAM_SKILL_MARKER}: ${JSON.stringify(team.id)}`)) return name;
			continue;
		}
		if (await pathExists(join(paths.skillsRoot, name))) continue;
		await atomicWriteFileAsync(file, renderTeamSkill(name, team, sources.profiles));
		return name;
	}
}

async function writeArchiveManifest(
	directory: string,
	session: LegacyTeamSession,
	title: string,
	coordinationPath: string | undefined,
): Promise<void> {
	const manifest = join(directory, "session.json");
	if (await pathExists(manifest)) return;
	await atomicWriteFileAsync(
		manifest,
		`${JSON.stringify(
			{
				teamId: session.teamId,
				teamSessionId: session.id,
				title,
				coordinationConversation: coordinationPath ?? null,
				members: session.memberPaths.map((path) => ({ original: path, archived: basename(path) })),
			},
			null,
			2,
		)}\n`,
	);
}

/** Moves a conversation file and its snapshot into a directory; returns its path there. */
async function moveConversationFile(path: string, directory: string): Promise<string> {
	const target = join(directory, basename(path));
	if (resolve(path) === resolve(target)) return path;
	const snapshot = conversationSnapshotPath(path);
	if (snapshot && (await pathExists(snapshot)) && !(await pathExists(join(directory, basename(snapshot))))) {
		await movePath(snapshot, join(directory, basename(snapshot)));
	}
	if ((await pathExists(path)) && !(await pathExists(target))) await movePath(path, target);
	return target;
}

function conversationSnapshotPath(path: string): string | undefined {
	const suffix = ".conversation.jsonl";
	if (!path.endsWith(suffix)) return undefined;
	return join(dirname(path), `${basename(path, suffix)}.snapshot.json`);
}

/** Moves a whole input into the archive under its own name; a second copy (after a downgrade) gets a suffix. */
async function moveIntoArchive(source: string, archiveRoot: string): Promise<void> {
	const name =
		basename(source) === "agent-teams" && dirname(source).endsWith("desktop-app")
			? "desktop-app-agent-teams"
			: basename(source);
	for (let attempt = 1; ; attempt += 1) {
		const target = join(archiveRoot, attempt === 1 ? name : `${name}.${attempt}`);
		if (await pathExists(target)) continue;
		await movePath(source, target);
		return;
	}
}

async function movePath(source: string, target: string): Promise<void> {
	await mkdir(dirname(target), { recursive: true });
	try {
		await rename(source, target);
	} catch (error) {
		if (!isRecord(error) || error.code !== "EXDEV") throw error;
		await cp(source, target, { recursive: true, errorOnExist: true, force: false });
		await rm(source, { recursive: true, force: true });
	}
}

async function readHeaderCwd(path: string): Promise<string | undefined> {
	const header = await readHeader(path);
	return header && typeof header.value.cwd === "string" ? header.value.cwd : undefined;
}

/** Replaces the working directory in the first line of a conversation file, as the runtime's relocate does. */
async function rewriteHeaderCwd(path: string, cwd: string): Promise<void> {
	const text = await readFile(path, "utf8");
	const newline = text.indexOf("\n");
	const header: unknown = JSON.parse(newline === -1 ? text : text.slice(0, newline));
	if (!isRecord(header) || header.cwd === cwd) return;
	await atomicWriteFileAsync(
		path,
		`${JSON.stringify({ ...header, cwd })}${newline === -1 ? "" : text.slice(newline)}`,
	);
}

async function readHeader(path: string): Promise<{ readonly value: Record<string, unknown> } | undefined> {
	let handle: Awaited<ReturnType<typeof open>> | undefined;
	try {
		handle = await open(path, "r");
		const buffer = Buffer.alloc(64 * 1024);
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
		const text = buffer.toString("utf8", 0, bytesRead);
		const newline = text.indexOf("\n");
		const value: unknown = JSON.parse(newline === -1 ? text : text.slice(0, newline));
		return isRecord(value) ? { value } : undefined;
	} catch {
		return undefined;
	} finally {
		await handle?.close();
	}
}

async function readOptionalText(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
}

/** UUID-shaped digest: chat workspaces are UUID-named, and a rerun must land on the same directory. */
function deterministicUuid(seed: string): string {
	const hex = createHash("sha256").update(seed, "utf8").digest("hex");
	const variant = ((Number.parseInt(hex[16] ?? "0", 16) & 0x3) | 0x8).toString(16);
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function isWithin(root: string, candidate: string): boolean {
	if (!candidate) return false;
	const path = relative(resolve(root), resolve(candidate));
	return path.length > 0 && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

const silentLog: AgentTeamRetirementLog = { info: () => undefined, warn: () => undefined };

export type { AgentTeamRetirementReport };
