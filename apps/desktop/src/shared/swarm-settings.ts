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
}

export const SWARM_MAX_ACTIVE_WORKERS = { min: 1, max: 8, default: 5 } as const;
export const SWARM_MAX_WORKERS_PER_SWARM = { min: 1, max: 64, default: 16 } as const;
export const SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS: readonly string[] = ["--dangerously-skip-permissions", "--yolo"];
const MAX_FLAG_LENGTH = 128;
const MAX_FLAGS = 64;

export const DEFAULT_SWARM_SETTINGS: SwarmSettings = {
	maxActiveWorkers: SWARM_MAX_ACTIVE_WORKERS.default,
	maxWorkersPerSwarm: SWARM_MAX_WORKERS_PER_SWARM.default,
	costPauseLimit: null,
	dangerousCommandFlags: SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS,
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
	};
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
