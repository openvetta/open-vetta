import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type AgentProfile, normalizeMentionHandle, parseAgentProfile } from "../../shared/agent-profiles.js";
import { resolveAgentBlueprint } from "./agent-blueprint-registry.js";

/** Fields the Agent Team layout stored on a profile that a library profile no longer has. */
const DROPPED_FIELDS = ["avatarBackground", "scope", "copiedFrom"] as const;

export interface LegacyAgentProfileImport {
	readonly profiles: readonly AgentProfile[];
	/** False when the legacy index never recorded that the host's own preset profiles were cleaned up. */
	readonly hostPresetsRetired: boolean;
}

export interface LegacyImportLog {
	warn(message: string, data?: Record<string, unknown>): void;
}

/**
 * Reads the library profiles out of the Agent Team configuration tree (layout v2: `index.json` maps each profile
 * id to `agents/<dir>/` holding `agent.json`, `description.md` and an optional `system-prompt.md`).
 *
 * Team-scoped copies stay behind: they belong to their team and the Agent Team retirement archives them. A
 * directory that cannot be read is skipped and logged. No index means no library. An index this reader does not
 * understand throws, so the caller records nothing and a later run can still import. The tree is only read.
 */
export async function readLegacyAgentProfiles(root: string, log: LegacyImportLog): Promise<LegacyAgentProfileImport> {
	const text = await readOptionalText(join(root, "index.json"));
	if (text === undefined) return { profiles: [], hostPresetsRetired: true };
	const index: unknown = JSON.parse(text);
	if (!isRecord(index) || index.layoutVersion !== 2 || !isRecord(index.agents)) {
		throw new Error("Unsupported Agent Team configuration index");
	}
	const profiles: AgentProfile[] = [];
	const handles = new Set<string>();
	const entries = Object.entries(index.agents).sort(([, left], [, right]) =>
		String(left).localeCompare(String(right)),
	);
	for (const [id, directory] of entries) {
		if (typeof directory !== "string") continue;
		let profile: AgentProfile | undefined;
		try {
			profile = await readLibraryProfile(join(root, "agents", directory), id);
		} catch (error) {
			log.warn("skipped an unreadable legacy agent profile", { directory, error: errorMessage(error) });
			continue;
		}
		if (!profile) continue;
		const handle = normalizeMentionHandle(profile.mentionHandle);
		if (handles.has(handle)) {
			log.warn("skipped a legacy agent profile with a duplicate handle", { directory });
			continue;
		}
		handles.add(handle);
		profiles.push(profile);
	}
	return { profiles, hostPresetsRetired: index.hostPresetsRetired === true };
}

/** The library profile in this directory; undefined for a team-scoped copy. Throws when the files are unreadable. */
async function readLibraryProfile(directory: string, id: string): Promise<AgentProfile | undefined> {
	const metadata: unknown = JSON.parse(await readFile(join(directory, "agent.json"), "utf8"));
	if (!isRecord(metadata)) throw new Error("agent.json is not an object");
	if (isRecord(metadata.scope) && metadata.scope.kind !== "library") return undefined;
	const fields: Record<string, unknown> = { ...metadata };
	for (const field of DROPPED_FIELDS) delete fields[field];
	const systemPrompt = storedSystemPrompt(await readOptionalText(join(directory, "system-prompt.md")), fields);
	const profile = parseAgentProfile({
		...fields,
		description: await readFile(join(directory, "description.md"), "utf8"),
		...(systemPrompt !== undefined ? { systemPrompt } : {}),
	});
	if (!profile) throw new Error("agent profile fields are invalid");
	if (profile.id !== id) throw new Error(`agent directory index mismatch: ${id}`);
	return profile;
}

/**
 * Whether `system-prompt.md` is an explicit override. An empty file is not, and neither is one that repeats the
 * blueprint default word for word: an old release materialized the default into the file, and treating it as an
 * override would keep later blueprint revisions from ever reaching the profile.
 */
function storedSystemPrompt(content: string | undefined, metadata: Record<string, unknown>): string | undefined {
	if (content === undefined || content.trim().length === 0) return undefined;
	const blueprintId = metadata.blueprintId;
	const fallback = typeof blueprintId === "string" ? resolveAgentBlueprint(blueprintId)?.systemPrompt : undefined;
	return fallback !== undefined && content.trimEnd() === fallback.trimEnd() ? undefined : content;
}

async function readOptionalText(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		if (isRecord(error) && error.code === "ENOENT") return undefined;
		throw error;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
