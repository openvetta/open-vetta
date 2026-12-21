import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { cp, lstat, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import type { PromptAttachmentRef } from "@vetta/runtime-core";
import type { ConversationDocument } from "@vetta/runtime-core/conversation";
import { FileConversationRepository, resolveSessionIdFromPath } from "@vetta/runtime-node/conversation";
import { type LegacyAgentProfile, parseLegacyAgentProfile } from "./legacy-agent-profiles.js";

/**
 * Where Agent Team data lived before it was retired. Every path is derived from the Vetta home so tests and
 * the app read the same layout. These are migration inputs only; nothing writes them any more.
 */
export interface AgentTeamRetirementPaths {
	readonly vettaHome: string;
	/** Team and agent definitions, workspaces and member model preferences (layout v2). */
	readonly configRoot: string;
	/** Which conversation files belonged to which Team session. */
	readonly ownershipCatalog: string;
	/** Product directory that held the pre-release sidecar session documents. */
	readonly sidecarRoot: string;
	readonly sidecarSessions: string;
	readonly archiveRoot: string;
	readonly skillsRoot: string;
	readonly conversationCwd: string;
	readonly conversationSessionDir: string;
}

export function agentTeamRetirementPaths(vettaHome: string): AgentTeamRetirementPaths {
	const conversationCwd = join(vettaHome, "conversation");
	return {
		vettaHome,
		configRoot: join(vettaHome, "agent-teams"),
		ownershipCatalog: join(vettaHome, "conversation-ownership.v1.json"),
		sidecarRoot: join(vettaHome, "desktop-app", "agent-teams"),
		sidecarSessions: join(vettaHome, "desktop-app", "agent-teams", "sessions"),
		archiveRoot: join(vettaHome, "archive", "agent-team"),
		skillsRoot: join(vettaHome, "skills"),
		conversationCwd,
		conversationSessionDir: join(conversationCwd, ".vetta", "sessions"),
	};
}

/** Schema-v1 Team events that a pre-release sidecar may still hold. */
export type LegacyTeamEvent =
	| {
			readonly type: "user-message";
			readonly id: string;
			readonly requestId: string;
			readonly text: string;
			readonly attachments?: readonly PromptAttachmentRef[];
			readonly timestamp: number;
	  }
	| {
			readonly type: "member-result";
			readonly id: string;
			readonly requestId: string;
			readonly memberId: string;
			readonly text: string;
			readonly timestamp: number;
	  };

export interface LegacyTeamSession {
	readonly id: string;
	readonly teamId: string;
	readonly title: string;
	readonly createdAt: number;
	/** The Team's public timeline, an ordinary conversation file. Absent only for sidecar-only sessions. */
	readonly coordinationPath?: string;
	/** Each member's private execution record; never shown in the sidebar. */
	readonly memberPaths: readonly string[];
	readonly memberProfileIds: Readonly<Record<string, string>>;
	/** Sidecar events that may not have been imported into the coordination conversation yet. */
	readonly legacyEvents: readonly LegacyTeamEvent[];
}

export interface LegacyTeamMember {
	readonly id: string;
	readonly handle: string;
	readonly profileId: string;
	readonly binding: "reference" | "copy";
	readonly responsibility?: string;
	readonly instructions?: string;
}

export interface LegacyTeamDefinition {
	readonly id: string;
	readonly name: string;
	readonly description: string;
	readonly leaderMemberId: string;
	readonly members: readonly LegacyTeamMember[];
	/** Maintained by a plugin; the plugin ships its own skill, so the user gets no copy. */
	readonly provided: boolean;
}

export interface LegacyAgentTeamSources {
	readonly sessions: readonly LegacyTeamSession[];
	readonly teams: readonly LegacyTeamDefinition[];
	readonly profiles: ReadonlyMap<string, LegacyAgentProfile>;
}

export interface LegacySourceLog {
	warn(message: string, data?: Record<string, unknown>): void;
}

/**
 * Reads every Team input that is still on disk. A Team session may be known to the ownership catalog, to a
 * sidecar, to its own coordination conversation, or to all three; the union is taken so no member record is
 * left in a place the sidebar would list. Unreadable pieces are skipped and logged: they are archived as files
 * either way, so skipping never loses data.
 */
export async function readLegacyAgentTeamSources(
	paths: AgentTeamRetirementPaths,
	log: LegacySourceLog,
): Promise<LegacyAgentTeamSources> {
	const [catalog, sidecars, config] = await Promise.all([
		readOwnershipCatalog(paths.ownershipCatalog, log),
		readSidecars(paths.sidecarSessions, log),
		readTeamConfiguration(paths.configRoot, log),
	]);
	const drafts = new Map<string, SessionDraft>();
	const draft = (id: string, teamId: string): SessionDraft => {
		let current = drafts.get(id);
		if (!current) {
			current = { id, teamId, titles: [], createdAt: 0, memberPaths: new Set(), memberProfileIds: {}, events: [] };
			drafts.set(id, current);
		}
		return current;
	};
	for (const record of catalog) {
		const session = draft(record.teamSessionId, record.teamId);
		if (record.role === "coordination") session.coordinationPath ??= record.sessionPath;
		else session.memberPaths.add(record.sessionPath);
		session.titles.push(record.title);
		session.createdAt ||= record.createdAt;
	}
	for (const sidecar of sidecars) {
		const session = draft(sidecar.id, sidecar.teamId);
		session.coordinationPath ??= sidecar.coordinationPath;
		for (const path of sidecar.memberPaths) session.memberPaths.add(path);
		Object.assign(session.memberProfileIds, sidecar.memberProfileIds);
		session.titles.push(sidecar.title);
		session.createdAt ||= sidecar.createdAt;
		session.events.push(...sidecar.events);
	}
	for (const session of drafts.values()) {
		if (!session.coordinationPath) continue;
		const state = await readSessionStateRecord(session.coordinationPath, paths, log);
		if (!state) continue;
		for (const path of state.memberPaths) session.memberPaths.add(path);
		Object.assign(session.memberProfileIds, state.memberProfileIds);
		session.titles.unshift(state.title);
	}
	return {
		sessions: [...drafts.values()].map((session) => ({
			id: session.id,
			teamId: session.teamId,
			title: session.titles.find((title) => title.trim().length > 0)?.trim() ?? "",
			createdAt: session.createdAt,
			...(session.coordinationPath ? { coordinationPath: session.coordinationPath } : {}),
			memberPaths: [...session.memberPaths].filter((path) => path !== session.coordinationPath),
			memberProfileIds: session.memberProfileIds,
			legacyEvents: session.events,
		})),
		teams: config.teams,
		profiles: config.profiles,
	};
}

interface SessionDraft {
	readonly id: string;
	readonly teamId: string;
	readonly titles: string[];
	createdAt: number;
	coordinationPath?: string;
	readonly memberPaths: Set<string>;
	readonly memberProfileIds: Record<string, string>;
	readonly events: LegacyTeamEvent[];
}

interface CatalogRecord {
	readonly sessionPath: string;
	readonly teamId: string;
	readonly teamSessionId: string;
	readonly role: "coordination" | "member";
	readonly title: string;
	readonly createdAt: number;
}

async function readOwnershipCatalog(path: string, log: LegacySourceLog): Promise<readonly CatalogRecord[]> {
	const value = await readOptionalJson(path, log);
	if (!isRecord(value) || !Array.isArray(value.records)) return [];
	return value.records.flatMap((record): CatalogRecord[] => {
		if (!isRecord(record) || !isRecord(record.owner) || typeof record.sessionPath !== "string") return [];
		const { owner } = record;
		if (owner.kind !== "agent-team" || typeof owner.teamId !== "string" || typeof owner.teamSessionId !== "string") {
			return [];
		}
		if (owner.role !== "coordination" && owner.role !== "member") return [];
		return [
			{
				sessionPath: record.sessionPath,
				teamId: owner.teamId,
				teamSessionId: owner.teamSessionId,
				role: owner.role,
				title: typeof record.title === "string" ? record.title : "",
				createdAt: typeof record.createdAt === "number" ? record.createdAt : 0,
			},
		];
	});
}

interface SidecarSession {
	readonly id: string;
	readonly teamId: string;
	readonly title: string;
	readonly createdAt: number;
	readonly coordinationPath?: string;
	readonly memberPaths: readonly string[];
	readonly memberProfileIds: Readonly<Record<string, string>>;
	readonly events: readonly LegacyTeamEvent[];
}

async function readSidecars(root: string, log: LegacySourceLog): Promise<readonly SidecarSession[]> {
	const entries = await readDirectory(root);
	const sessions: SidecarSession[] = [];
	for (const entry of entries) {
		if (!entry.isFile() || extname(entry.name) !== ".json") continue;
		const value = await readOptionalJson(join(root, entry.name), log);
		const session = parseTeamSessionSnapshot(value);
		if (!session) {
			log.warn("skipped unreadable Agent Team sidecar", { file: entry.name });
			continue;
		}
		sessions.push({ ...session, events: parseLegacyEvents(isRecord(value) ? value.events : undefined) });
	}
	return sessions;
}

/** The fields shared by a sidecar document and the session-state record inside a coordination conversation. */
function parseTeamSessionSnapshot(value: unknown): Omit<SidecarSession, "events"> | undefined {
	if (!isRecord(value) || typeof value.id !== "string" || typeof value.teamId !== "string") return undefined;
	const memberPaths: string[] = [];
	const memberProfileIds: Record<string, string> = {};
	if (isRecord(value.memberRuntime)) {
		for (const [memberId, runtime] of Object.entries(value.memberRuntime)) {
			if (!isRecord(runtime) || typeof runtime.sessionPath !== "string") continue;
			memberPaths.push(runtime.sessionPath);
			if (typeof runtime.agentProfileId === "string") memberProfileIds[memberId] = runtime.agentProfileId;
		}
	}
	const coordination = isRecord(value.coordinationRuntime) ? value.coordinationRuntime.sessionPath : undefined;
	return {
		id: value.id,
		teamId: value.teamId,
		title: typeof value.title === "string" ? value.title : "",
		createdAt: typeof value.createdAt === "number" ? value.createdAt : 0,
		...(typeof coordination === "string" ? { coordinationPath: coordination } : {}),
		memberPaths,
		memberProfileIds,
	};
}

function parseLegacyEvents(value: unknown): readonly LegacyTeamEvent[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((event): LegacyTeamEvent[] => {
		if (!isRecord(event) || typeof event.id !== "string" || typeof event.requestId !== "string") return [];
		if (typeof event.text !== "string" || typeof event.timestamp !== "number") return [];
		if (event.type === "user-message") {
			return [
				{
					type: "user-message",
					id: event.id,
					requestId: event.requestId,
					text: event.text,
					timestamp: event.timestamp,
					...(Array.isArray(event.attachments) && event.attachments.length > 0
						? { attachments: event.attachments as PromptAttachmentRef[] }
						: {}),
				},
			];
		}
		if (event.type === "member-result" && typeof event.memberId === "string") {
			return [
				{
					type: "member-result",
					id: event.id,
					requestId: event.requestId,
					memberId: event.memberId,
					text: event.text,
					timestamp: event.timestamp,
				},
			];
		}
		// Delegations were routing metadata, never shown as messages.
		return [];
	});
}

async function readSessionStateRecord(
	coordinationPath: string,
	paths: AgentTeamRetirementPaths,
	log: LegacySourceLog,
): Promise<
	| {
			readonly title: string;
			readonly memberPaths: readonly string[];
			readonly memberProfileIds: Readonly<Record<string, string>>;
	  }
	| undefined
> {
	const path = await locateCoordinationConversation(coordinationPath, paths);
	if (!path) return undefined;
	const document = await readConversationDocument(path, log);
	if (!document) return undefined;
	for (let index = document.entries.length - 1; index >= 0; index -= 1) {
		const entry = document.entries[index];
		if (entry?.type !== "custom" || entry.customType !== "agent-team.session-state.v1") continue;
		const snapshot = isRecord(entry.data) ? parseTeamSessionSnapshot(entry.data.session) : undefined;
		if (snapshot) return snapshot;
	}
	return undefined;
}

/**
 * A coordination conversation may already have been moved into the chat session directory by an earlier run
 * that stopped halfway; the file name is stable, so look there too.
 */
export async function locateCoordinationConversation(
	path: string,
	paths: AgentTeamRetirementPaths,
): Promise<string | undefined> {
	if (await pathExists(path)) return path;
	const relocated = join(paths.conversationSessionDir, basename(path));
	return (await pathExists(relocated)) ? relocated : undefined;
}

export async function readConversationDocument(
	path: string,
	log: LegacySourceLog,
): Promise<ConversationDocument | undefined> {
	const sessionId = resolveSessionIdFromPath(dirname(path), path);
	if (!sessionId) return undefined;
	const repository = new FileConversationRepository({ rootDir: dirname(path) });
	try {
		return await repository.readDocument(sessionId);
	} catch (error) {
		log.warn("could not read Agent Team conversation", { path, error: errorMessage(error) });
		return undefined;
	} finally {
		await repository.close();
	}
}

interface TeamConfiguration {
	readonly teams: readonly LegacyTeamDefinition[];
	readonly profiles: ReadonlyMap<string, LegacyAgentProfile>;
}

/** The profiles of the Agent Team configuration tree, where every released version kept them. */
export async function readLegacyTreeAgentProfiles(
	root: string,
	log: LegacySourceLog,
): Promise<ReadonlyMap<string, LegacyAgentProfile>> {
	return (await readTeamConfiguration(root, log)).profiles;
}

/** Reads storage layout v2, the only layout any released version wrote. */
async function readTeamConfiguration(root: string, log: LegacySourceLog): Promise<TeamConfiguration> {
	const index = await readOptionalJson(join(root, "index.json"), log);
	if (!isRecord(index) || index.layoutVersion !== 2) return { teams: [], profiles: new Map() };
	const profiles = new Map<string, LegacyAgentProfile>();
	for (const [id, directory] of directoryEntries(index.agents)) {
		const profile = await readAgentProfile(join(root, "agents", directory), log);
		if (profile?.id === id) profiles.set(id, profile);
	}
	const teams: LegacyTeamDefinition[] = [];
	for (const [id, directory] of directoryEntries(index.teams)) {
		const team = await readTeamDefinition(join(root, "teams", directory), log);
		if (team?.id === id) teams.push(team);
	}
	return { teams, profiles };
}

async function readAgentProfile(directory: string, log: LegacySourceLog): Promise<LegacyAgentProfile | undefined> {
	return parseLegacyAgentProfile(await readOptionalJson(join(directory, "agent.json"), log), {
		description: (await readOptionalText(join(directory, "description.md"))) ?? "",
		systemPrompt: (await readOptionalText(join(directory, "system-prompt.md"))) ?? "",
	});
}

async function readTeamDefinition(directory: string, log: LegacySourceLog): Promise<LegacyTeamDefinition | undefined> {
	const value = await readOptionalJson(join(directory, "team.json"), log);
	if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") return undefined;
	if (typeof value.leaderMemberId !== "string" || !Array.isArray(value.members)) return undefined;
	const members: LegacyTeamMember[] = [];
	for (const member of value.members) {
		if (!isRecord(member) || typeof member.id !== "string" || typeof member.handle !== "string") continue;
		const binding = isRecord(member.binding) ? member.binding : undefined;
		if (typeof binding?.agentProfileId !== "string") continue;
		const assignment = isRecord(member.assignment) ? member.assignment : {};
		const responsibility = typeof assignment.responsibility === "string" ? assignment.responsibility.trim() : "";
		const instructions = (
			await readOptionalText(join(directory, "members", memberAssignmentFileName(member.id, member.handle)))
		)?.trim();
		members.push({
			id: member.id,
			handle: member.handle,
			profileId: binding.agentProfileId,
			binding: binding.kind === "copy" ? "copy" : "reference",
			...(responsibility ? { responsibility } : {}),
			...(instructions ? { instructions } : {}),
		});
	}
	return {
		id: value.id,
		name: value.name,
		description: (await readOptionalText(join(directory, "description.md")))?.trim() ?? "",
		leaderMemberId: value.leaderMemberId,
		members,
		provided: isRecord(value.source),
	};
}

/**
 * Directory key used by Agent Team storage layout v2 (slug of a display name plus an id digest). Kept here
 * because member assignments are stored under it.
 */
export function legacyStorageKey(name: string, id: string): string {
	const words = name
		.normalize("NFKC")
		.match(/[\p{L}\p{N}]+/gu)
		?.join("-")
		.toLocaleLowerCase("en-US");
	const slug =
		[...(words || "resource")]
			.slice(0, 48)
			.join("")
			.replace(/[. ]+$/u, "") || "resource";
	const digest = createHash("sha256").update(id, "utf8").digest("hex").slice(0, 10);
	return `${slug}--${digest}`;
}

export function memberAssignmentFileName(memberId: string, handle: string): string {
	return `${legacyStorageKey(handle, memberId)}.md`;
}

function directoryEntries(value: unknown): Array<readonly [string, string]> {
	if (!isRecord(value)) return [];
	return Object.entries(value).flatMap(([id, directory]) =>
		typeof directory === "string" && isPlainDirectoryName(directory) ? [[id, directory] as const] : [],
	);
}

function isPlainDirectoryName(name: string): boolean {
	return name.length > 0 && name !== "." && name !== ".." && !name.includes("/") && !name.includes("\\");
}

async function readDirectory(path: string): Promise<readonly Dirent[]> {
	try {
		return await readdir(path, { withFileTypes: true });
	} catch (error) {
		if (isMissing(error)) return [];
		throw error;
	}
}

async function readOptionalJson(path: string, log: LegacySourceLog): Promise<unknown> {
	const text = await readOptionalText(path);
	if (text === undefined) return undefined;
	try {
		return JSON.parse(text);
	} catch (error) {
		log.warn("skipped unreadable Agent Team file", { path, error: errorMessage(error) });
		return undefined;
	}
}

async function readOptionalText(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		if (isMissing(error) || isNotFile(error)) return undefined;
		throw error;
	}
}

/** Renames, or copies and removes across devices; the target must not exist. */
export async function movePath(source: string, target: string): Promise<void> {
	await mkdir(dirname(target), { recursive: true });
	try {
		await rename(source, target);
	} catch (error) {
		if (!isRecord(error) || error.code !== "EXDEV") throw error;
		await cp(source, target, { recursive: true, errorOnExist: true, force: false });
		await rm(source, { recursive: true, force: true });
	}
}

export async function pathExists(path: string): Promise<boolean> {
	try {
		await lstat(path);
		return true;
	} catch (error) {
		if (isMissing(error)) return false;
		throw error;
	}
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isMissing(error: unknown): boolean {
	return isRecord(error) && error.code === "ENOENT";
}

function isNotFile(error: unknown): boolean {
	return isRecord(error) && (error.code === "EISDIR" || error.code === "ENOTDIR");
}

export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
