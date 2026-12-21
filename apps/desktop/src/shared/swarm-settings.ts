/**
 * Swarm settings (docs/swarm/contracts.md「设置项」). Main normalizes what is on disk with
 * these bounds; the settings page uses the same bounds for its inputs.
 */
export interface SwarmSettings {
	/** Workers running a model at once; queued and standby workers do not count. */
	readonly maxActiveWorkers: number;
	/** Workers one swarm may ever start, retired ones included. */
	readonly maxWorkersPerSwarm: number;
	/** Spend in USD that pauses the swarm; null when the user has not set one. */
	readonly costPauseLimit: number | null;
	/**
	 * Flags that mark an external CLI call as dangerous; only applies in full-access mode.
	 * The built-in flags always come first and cannot be removed; the user only appends.
	 */
	readonly dangerousCommandFlags: readonly string[];
	/**
	 * Paths workers' sandboxed commands may read but not write, such as an external tool's login
	 * directory. Absolute or starting with `~/`; empty by default.
	 */
	readonly sandboxReadOnlyPaths: readonly string[];
	/**
	 * "provider/id" workers run on when the coordinator names no model; null follows the coordinator's
	 * model. A model the coordinator names wins; one no longer available falls back to the coordinator's.
	 */
	readonly workerDefaultModel: string | null;
}

export const SWARM_MAX_ACTIVE_WORKERS = { min: 1, max: 8, default: 5 } as const;
export const SWARM_MAX_WORKERS_PER_SWARM = { min: 1, max: 64, default: 16 } as const;
export const SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS: readonly string[] = ["--dangerously-skip-permissions", "--yolo"];
const MAX_FLAG_LENGTH = 128;
const MAX_FLAGS = 64;
const MAX_PATH_LENGTH = 1024;
const MAX_PATHS = 32;
const MAX_MODEL_KEY_LENGTH = 512;

export const DEFAULT_SWARM_SETTINGS: SwarmSettings = {
	maxActiveWorkers: SWARM_MAX_ACTIVE_WORKERS.default,
	maxWorkersPerSwarm: SWARM_MAX_WORKERS_PER_SWARM.default,
	costPauseLimit: null,
	dangerousCommandFlags: SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS,
	sandboxReadOnlyPaths: [],
	workerDefaultModel: null,
};

/** Reads stored settings: out-of-range counts are clamped, anything unreadable falls back to the default. */
export function normalizeSwarmSettings(value: unknown): SwarmSettings {
	const fields = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
	return {
		maxActiveWorkers: clampCount(fields.maxActiveWorkers, SWARM_MAX_ACTIVE_WORKERS),
		maxWorkersPerSwarm: clampCount(fields.maxWorkersPerSwarm, SWARM_MAX_WORKERS_PER_SWARM),
		costPauseLimit:
			typeof fields.costPauseLimit === "number" &&
			Number.isFinite(fields.costPauseLimit) &&
			fields.costPauseLimit > 0
				? fields.costPauseLimit
				: null,
		dangerousCommandFlags: normalizeFlags(fields.dangerousCommandFlags),
		sandboxReadOnlyPaths: normalizeSandboxReadOnlyPaths(fields.sandboxReadOnlyPaths),
		workerDefaultModel: normalizeModelKey(fields.workerDefaultModel),
	};
}

/** A "provider/id" key, or null: anything else follows the coordinator. */
function normalizeModelKey(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const key = value.trim();
	const slash = key.indexOf("/");
	return key.length <= MAX_MODEL_KEY_LENGTH && slash > 0 && slash < key.length - 1 ? key : null;
}

function clampCount(value: unknown, bounds: { readonly min: number; readonly max: number; readonly default: number }) {
	if (typeof value !== "number" || !Number.isFinite(value)) return bounds.default;
	return Math.min(bounds.max, Math.max(bounds.min, Math.round(value)));
}

function normalizeFlags(value: unknown): readonly string[] {
	const flags = [...SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS];
	if (!Array.isArray(value)) return flags;
	for (const item of value) {
		if (typeof item !== "string") continue;
		const flag = item.trim();
		if (flag.length === 0 || flag.length > MAX_FLAG_LENGTH || /\s/.test(flag) || flags.includes(flag)) continue;
		if (flags.length >= MAX_FLAGS) break;
		flags.push(flag);
	}
	return flags;
}

/** Whether `path` can be granted: absolute (POSIX or Windows) or under the home with `~/`. */
export function isSandboxReadOnlyPath(path: string): boolean {
	return path === "~" || path.startsWith("~/") || path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);
}

function normalizeSandboxReadOnlyPaths(value: unknown): readonly string[] {
	if (!Array.isArray(value)) return [];
	const paths: string[] = [];
	for (const item of value) {
		if (typeof item !== "string") continue;
		const path = item.trim();
		if (path.length === 0 || path.length > MAX_PATH_LENGTH || !isSandboxReadOnlyPath(path) || paths.includes(path))
			continue;
		if (paths.length >= MAX_PATHS) break;
		paths.push(path);
	}
	return paths;
}
