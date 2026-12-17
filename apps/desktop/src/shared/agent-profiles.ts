/**
 * Agent profiles: the personas a user binds to an ordinary conversation, a scheduled task or a swarm worker.
 * Shared by the main process, which owns `~/.vetta/agent-profiles/profiles.json`, and the renderer.
 */

export interface AgentAbilitySelection {
	/**
	 * `all` inherits every globally enabled capability, including capabilities installed later.
	 * Missing values come from old documents and keep the previous `custom` semantics.
	 */
	readonly selectionMode?: "all" | "custom";
	readonly skills: readonly string[];
	readonly mcpServers: readonly string[];
	readonly plugins: readonly string[];
	/** Extension-owned capability selections. Keys are extension IDs; values are resource IDs. */
	readonly extensions?: Readonly<Record<string, readonly string[]>>;
}

/**
 * Who maintains a resource. `plugin` means a plugin contributed it: the plugin owns the persona and avatar, the
 * host only lays the profile down and shows where it came from.
 */
export interface AgentResourceSource {
	readonly kind: "plugin";
	readonly pluginId: string;
	/** Key of the name in the provider's locale bundle (without `%`); `name` keeps the default-locale literal. */
	readonly nameKey?: string;
	/** Key of the description, like {@link AgentResourceSource.nameKey}. */
	readonly descriptionKey?: string;
}

export interface AgentProfile {
	readonly id: string;
	readonly revision: number;
	readonly name: string;
	readonly description: string;
	readonly avatar?: string;
	readonly mentionHandle: string;
	readonly blueprintId: string;
	/** Explicit override; absent means the blueprint's prompt applies. */
	readonly systemPrompt?: string;
	readonly abilities: AgentAbilitySelection;
	/** Absent for profiles the user created. A provider maintains its profiles; the host refuses edits to them. */
	readonly source?: AgentResourceSource;
	readonly createdAt: number;
	readonly updatedAt: number;
}

export interface AgentBlueprint {
	readonly id: string;
	/** i18n key; plugin blueprints carry the literal {@link AgentBlueprint.name} instead. */
	readonly nameKey: string;
	readonly descriptionKey: string;
	/** Literal name of a plugin blueprint; wins over `nameKey` when present. */
	readonly name?: string;
	readonly description?: string;
	readonly systemPrompt: string;
	readonly defaultAbilities: AgentAbilitySelection;
	readonly source?: AgentResourceSource;
	readonly avatarUrl?: string;
	/** Plugins always active for this agent; the ability panel cannot switch them off. */
	readonly pinnedPlugins?: readonly string[];
}

export interface CreateAgentProfileInput {
	readonly name: string;
	readonly description?: string;
	readonly avatar?: string;
	readonly mentionHandle: string;
	readonly blueprintId: string;
	readonly abilities?: Partial<AgentAbilitySelection>;
}

export interface UpdateAgentProfileInput {
	readonly expectedRevision: number;
	readonly name: string;
	readonly description: string;
	readonly avatar?: string;
	readonly mentionHandle: string;
	/** Blank clears the override. */
	readonly systemPrompt?: string;
	readonly abilities: AgentAbilitySelection;
}

export interface DeleteAgentProfileInput {
	readonly expectedRevision: number;
}

export const AGENT_PROFILES_SCHEMA_VERSION = 1 as const;

/** What `profiles.json` holds. */
export interface AgentProfilesDocument {
	readonly schemaVersion: typeof AGENT_PROFILES_SCHEMA_VERSION;
	readonly revision: number;
	readonly profiles: readonly AgentProfile[];
}

export const EMPTY_AGENT_ABILITIES: AgentAbilitySelection = Object.freeze({
	selectionMode: "custom",
	skills: Object.freeze([]),
	mcpServers: Object.freeze([]),
	plugins: Object.freeze([]),
});

export function normalizeMentionHandle(value: string): string {
	return value.normalize("NFKC").trim().replace(/^@+/, "").toLocaleLowerCase("en-US");
}

const PLUGIN_BLUEPRINT_PREFIX = "plugin:";

/** The global blueprint id of an agent a plugin contributes. */
export function pluginBlueprintId(pluginId: string, agentId: string): string {
	return `${PLUGIN_BLUEPRINT_PREFIX}${pluginId}:${agentId}`;
}

/** Undefined when the id is not a plugin blueprint id. */
export function parsePluginBlueprintId(
	id: string,
): { readonly pluginId: string; readonly agentId: string } | undefined {
	if (!id.startsWith(PLUGIN_BLUEPRINT_PREFIX)) return undefined;
	const rest = id.slice(PLUGIN_BLUEPRINT_PREFIX.length);
	const separator = rest.lastIndexOf(":");
	if (separator <= 0 || separator === rest.length - 1) return undefined;
	return { pluginId: rest.slice(0, separator), agentId: rest.slice(separator + 1) };
}

export function parseCreateAgentProfileInput(value: unknown): CreateAgentProfileInput {
	const fields = record(value, ["name", "description", "avatar", "mentionHandle", "blueprintId", "abilities"]);
	if (
		!fields ||
		!isName(fields.name) ||
		!optional(fields.description, isText) ||
		!optional(fields.avatar, isAvatar) ||
		!isId(fields.mentionHandle) ||
		!isId(fields.blueprintId) ||
		!optional(fields.abilities, (abilities) => isAbilities(abilities, true))
	) {
		throw new Error("Invalid create agent profile input");
	}
	return fields as unknown as CreateAgentProfileInput;
}

export function parseUpdateAgentProfileInput(value: unknown): UpdateAgentProfileInput {
	const fields = record(value, [
		"expectedRevision",
		"name",
		"description",
		"avatar",
		"mentionHandle",
		"systemPrompt",
		"abilities",
	]);
	if (
		!fields ||
		!isRevision(fields.expectedRevision) ||
		!isName(fields.name) ||
		!isText(fields.description) ||
		!optional(fields.avatar, isAvatar) ||
		!isId(fields.mentionHandle) ||
		!optional(fields.systemPrompt, isText) ||
		!isAbilities(fields.abilities, false)
	) {
		throw new Error("Invalid update agent profile input");
	}
	return fields as unknown as UpdateAgentProfileInput;
}

export function parseDeleteAgentProfileInput(value: unknown): DeleteAgentProfileInput {
	const fields = record(value, ["expectedRevision"]);
	if (!fields || !isRevision(fields.expectedRevision)) throw new Error("Invalid delete agent profile input");
	return fields as unknown as DeleteAgentProfileInput;
}

/** One stored profile; undefined when any field is missing, malformed or unknown. */
export function parseAgentProfile(value: unknown): AgentProfile | undefined {
	const fields = record(value, [
		"id",
		"revision",
		"name",
		"description",
		"avatar",
		"mentionHandle",
		"blueprintId",
		"systemPrompt",
		"abilities",
		"source",
		"createdAt",
		"updatedAt",
	]);
	if (
		!fields ||
		!isId(fields.id) ||
		!isRevision(fields.revision) ||
		!isName(fields.name) ||
		!isText(fields.description) ||
		!optional(fields.avatar, isAvatar) ||
		!isId(fields.mentionHandle) ||
		!isId(fields.blueprintId) ||
		!optional(fields.systemPrompt, isText) ||
		!isAbilities(fields.abilities, false) ||
		!optional(fields.source, isResourceSource) ||
		!isTimestamp(fields.createdAt) ||
		!isTimestamp(fields.updatedAt)
	) {
		return undefined;
	}
	return fields as unknown as AgentProfile;
}

/** The stored document. Ids and mention handles are unique across the library. */
export function parseAgentProfilesDocument(value: unknown): AgentProfilesDocument {
	const fields = record(value, ["schemaVersion", "revision", "profiles"]);
	if (
		!fields ||
		fields.schemaVersion !== AGENT_PROFILES_SCHEMA_VERSION ||
		!isCount(fields.revision) ||
		!Array.isArray(fields.profiles)
	) {
		throw new Error("Invalid agent profiles document");
	}
	const ids = new Set<string>();
	const handles = new Set<string>();
	const profiles = fields.profiles.map((candidate: unknown, index) => {
		const profile = parseAgentProfile(candidate);
		if (!profile) throw new Error(`Invalid agent profile at index ${index}`);
		if (ids.has(profile.id)) throw new Error(`Duplicate agent profile id: ${profile.id}`);
		ids.add(profile.id);
		const handle = normalizeMentionHandle(profile.mentionHandle);
		if (handles.has(handle)) throw new Error(`Duplicate agent mention handle: ${profile.mentionHandle}`);
		handles.add(handle);
		return profile;
	});
	return { schemaVersion: AGENT_PROFILES_SCHEMA_VERSION, revision: fields.revision as number, profiles };
}

const MAX_ID_LENGTH = 256;
const MAX_NAME_LENGTH = 128;
const MAX_TEXT_LENGTH = 64_000;
const MAX_AVATAR_LENGTH = 2_048;
const MAX_LIST_ITEMS = 512;
/** One line, no leading or trailing whitespace. */
const ID_PATTERN = /^\S(?:[^\r\n]*\S)?$/;

/** The object's own fields, or undefined when it is not a plain object or carries a field outside `allowed`. */
function record(value: unknown, allowed: readonly string[]): Record<string, unknown> | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const fields = value as Record<string, unknown>;
	return Object.keys(fields).every((key) => allowed.includes(key)) ? fields : undefined;
}

function optional(value: unknown, check: (value: unknown) => boolean): boolean {
	return value === undefined || check(value);
}

function isId(value: unknown): value is string {
	return typeof value === "string" && value.length <= MAX_ID_LENGTH && ID_PATTERN.test(value);
}

function isName(value: unknown): value is string {
	return typeof value === "string" && value.length <= MAX_NAME_LENGTH && /\S/.test(value);
}

function isText(value: unknown): value is string {
	return typeof value === "string" && value.length <= MAX_TEXT_LENGTH;
}

function isAvatar(value: unknown): value is string {
	return typeof value === "string" && value.length <= MAX_AVATAR_LENGTH;
}

function isCount(value: unknown): value is number {
	return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isRevision(value: unknown): value is number {
	return Number.isSafeInteger(value) && (value as number) >= 1;
}

function isTimestamp(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isIdList(value: unknown): value is readonly string[] {
	return (
		Array.isArray(value) &&
		value.length <= MAX_LIST_ITEMS &&
		value.every(isId) &&
		new Set(value).size === value.length
	);
}

/** `partial` accepts a selection with any field left out, as profile creation does. */
function isAbilities(value: unknown, partial: boolean): boolean {
	const fields = record(value, ["selectionMode", "skills", "mcpServers", "plugins", "extensions"]);
	if (!fields) return false;
	const list = (item: unknown) => (partial ? optional(item, isIdList) : isIdList(item));
	return (
		optional(fields.selectionMode, (mode) => mode === "all" || mode === "custom") &&
		list(fields.skills) &&
		list(fields.mcpServers) &&
		list(fields.plugins) &&
		optional(fields.extensions, isExtensionSelections)
	);
}

function isExtensionSelections(value: unknown): boolean {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	return Object.entries(value).every(([key, resources]) => isId(key) && isIdList(resources));
}

function isResourceSource(value: unknown): boolean {
	const fields = record(value, ["kind", "pluginId", "nameKey", "descriptionKey"]);
	return (
		fields !== undefined &&
		fields.kind === "plugin" &&
		isId(fields.pluginId) &&
		optional(fields.nameKey, isId) &&
		optional(fields.descriptionKey, isId)
	);
}
