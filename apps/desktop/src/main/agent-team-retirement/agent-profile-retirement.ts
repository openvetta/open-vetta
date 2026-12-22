import { readFile, rmdir } from "node:fs/promises";
import { basename, join } from "node:path";
import type { ScheduledTask } from "../../shared/automation.js";
import {
	type AgentProfileRetirementReport,
	readAgentProfileRetirementReport,
	writeAgentProfileRetirementReport,
} from "./agent-profile-retirement-report.js";
import {
	agentProfileSkillBaseName,
	RETIRED_AGENT_PROFILE_SKILL_MARKER,
	renderAgentProfileSkill,
} from "./agent-profile-skill.js";
import { writeConvertedSkill } from "./converted-skill.js";
import { type LegacyAgentProfile, parseLegacyAgentProfile } from "./legacy-agent-profiles.js";
import {
	errorMessage,
	isMissing,
	isRecord,
	type LegacySourceLog,
	movePath,
	pathExists,
	readLegacyTreeAgentProfiles,
} from "./legacy-agent-team-sources.js";

export interface AgentProfileRetirementLog extends LegacySourceLog {
	info(message: string, data?: Record<string, unknown>): void;
}

/** Read-modify-write of the scheduled task list, serialized with the scheduler's own writes. */
export type MutateScheduledTasks = <T>(mutate: (tasks: ScheduledTask[]) => T) => Promise<T>;

export interface AgentProfileRetirementOptions {
	readonly vettaHome: string;
	readonly mutateScheduledTasks: MutateScheduledTasks;
	readonly now?: () => number;
	readonly log?: AgentProfileRetirementLog;
}

export interface AgentProfileRetirementPaths {
	/** The profile library of builds that had one (`agent-profiles/profiles.json`). */
	readonly profilesFile: string;
	readonly profilesRoot: string;
	/** Avatars users uploaded for their profiles. */
	readonly avatarsRoot: string;
	/** Where released versions kept profiles, inside the Agent Team configuration tree. */
	readonly legacyTreeRoot: string;
	readonly archiveRoot: string;
	readonly skillsRoot: string;
}

export function agentProfileRetirementPaths(vettaHome: string): AgentProfileRetirementPaths {
	const profilesRoot = join(vettaHome, "agent-profiles");
	return {
		profilesFile: join(profilesRoot, "profiles.json"),
		profilesRoot,
		avatarsRoot: join(vettaHome, "agent-avatars"),
		legacyTreeRoot: join(vettaHome, "agent-teams"),
		archiveRoot: join(vettaHome, "archive", "agent-profiles"),
		skillsRoot: join(vettaHome, "skills"),
	};
}

/**
 * Retires agent profiles in one pass (ADR-0186):
 *
 * 1. Each profile the user created becomes a skill in the user skill directory. Profiles a plugin or the host
 *    laid down are dropped with the plugin declaration that made them.
 * 2. A scheduled task bound to a converted profile gets `@skill:<name>` in front of its prompt; every binding is
 *    removed from the task.
 * 3. The library and the avatars move into `archive/agent-profiles/`; nothing reads them afterwards.
 *
 * The profiles come from `profiles.json` when it exists, else from the Agent Team tree, which the Agent Team
 * retirement archives right after this runs. Skills are recognized by their marker, a rewritten task has no
 * binding left, and `profiles.json` is archived last, so a run that stopped anywhere converges when run again.
 *
 * Returns the report when profile data was found (now or by an earlier run), undefined otherwise.
 */
export async function retireAgentProfiles(
	options: AgentProfileRetirementOptions,
): Promise<AgentProfileRetirementReport | undefined> {
	const paths = agentProfileRetirementPaths(options.vettaHome);
	const log = options.log ?? silentLog;
	const earlier = await readAgentProfileRetirementReport(paths.archiveRoot);
	const profiles = await readProfiles(paths, earlier !== undefined, log);
	if (profiles) {
		const skills = new Map<string, string>();
		for (const profile of profiles) {
			if (profile.provided || profile.scope !== "library") continue;
			skills.set(profile.id, await writeProfileSkill(profile, paths));
		}
		const rewrittenTasks = await options.mutateScheduledTasks((tasks) => unbindScheduledTasks(tasks, skills));
		if (!earlier) {
			const convertedProfiles = skills.size;
			await writeAgentProfileRetirementReport(paths.archiveRoot, {
				schemaVersion: 1,
				completedAt: (options.now ?? Date.now)(),
				convertedProfiles,
				skills: [...skills.values()],
				rewrittenTasks,
				archivePath: paths.archiveRoot,
				noticePending: convertedProfiles > 0 || rewrittenTasks > 0,
			});
		}
		log.info("agent profiles retired", { profiles: skills.size, tasks: rewrittenTasks });
	} else if (!earlier) {
		return undefined;
	}
	for (const input of [paths.avatarsRoot, paths.profilesFile]) {
		if (await pathExists(input)) await moveIntoArchive(input, paths.archiveRoot);
	}
	await rmdir(paths.profilesRoot).catch(() => undefined);
	return readAgentProfileRetirementReport(paths.archiveRoot);
}

/**
 * The profiles still to retire: the library file whenever it is present, the Agent Team tree only before the
 * first run finished. Undefined when there is nothing to read.
 */
async function readProfiles(
	paths: AgentProfileRetirementPaths,
	retiredBefore: boolean,
	log: AgentProfileRetirementLog,
): Promise<readonly LegacyAgentProfile[] | undefined> {
	let text: string | undefined;
	try {
		text = await readFile(paths.profilesFile, "utf8");
	} catch (error) {
		if (!isMissing(error)) throw error;
	}
	if (text !== undefined) return parseProfilesDocument(text, log);
	if (retiredBefore) return undefined;
	const tree = await readLegacyTreeAgentProfiles(paths.legacyTreeRoot, log);
	return tree.size > 0 ? [...tree.values()] : undefined;
}

/** A library that cannot be read converts nothing, but is still archived, so no data is lost. */
function parseProfilesDocument(text: string, log: AgentProfileRetirementLog): readonly LegacyAgentProfile[] {
	try {
		const document: unknown = JSON.parse(text);
		const entries = isRecord(document) && Array.isArray(document.profiles) ? document.profiles : [];
		return entries.flatMap((entry: unknown) => {
			const profile = parseLegacyAgentProfile(entry);
			return profile ? [profile] : [];
		});
	} catch (error) {
		log.warn("unreadable agent profile library archived without conversion", { error: errorMessage(error) });
		return [];
	}
}

function writeProfileSkill(profile: LegacyAgentProfile, paths: AgentProfileRetirementPaths): Promise<string> {
	return writeConvertedSkill({
		skillsRoot: paths.skillsRoot,
		baseName: agentProfileSkillBaseName(profile),
		marker: RETIRED_AGENT_PROFILE_SKILL_MARKER,
		sourceId: profile.id,
		render: (name) => renderAgentProfileSkill(name, profile),
	});
}

/**
 * Drops `agentProfileId` from every task. One bound to a converted profile starts with that skill instead, written
 * as the leading skill token the scheduler form shows as a skill chip. Returns how many tasks got a skill.
 */
export function unbindScheduledTasks(tasks: ScheduledTask[], skills: ReadonlyMap<string, string>): number {
	let rewritten = 0;
	for (const [index, task] of tasks.entries()) {
		if (!Object.hasOwn(task, "agentProfileId")) continue;
		const { agentProfileId, ...unbound } = task as ScheduledTask & { readonly agentProfileId?: unknown };
		const skill = typeof agentProfileId === "string" ? skills.get(agentProfileId) : undefined;
		if (skill) rewritten += 1;
		tasks[index] = skill ? { ...unbound, prompt: `@skill:${skill} ${unbound.prompt}` } : unbound;
	}
	return rewritten;
}

/** Moves an input into the archive under its own name; a second copy (after a downgrade) gets a suffix. */
async function moveIntoArchive(source: string, archiveRoot: string): Promise<void> {
	const name = basename(source);
	for (let attempt = 1; ; attempt += 1) {
		const target = join(archiveRoot, attempt === 1 ? name : `${name}.${attempt}`);
		if (await pathExists(target)) continue;
		await movePath(source, target);
		return;
	}
}

const silentLog: AgentProfileRetirementLog = { info: () => undefined, warn: () => undefined };
