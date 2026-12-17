/**
 * Automatic recovery budget of one piece of work (ADR-0125, rules 2 and 3).
 *
 * The budget is persisted with the work, so a restart cannot refill it, and it is
 * separate from attempt numbering, so a user-initiated retry does not use it up.
 */
export interface RetryBudget {
	readonly maxAutomaticRetries: number;
	readonly automaticRetries: number;
}

/** Extra automatic attempts a new piece of work gets when nothing else is configured. */
export const DEFAULT_AUTOMATIC_RETRIES = 2;
/** Highest limit a user may configure. */
export const MAX_AUTOMATIC_RETRIES_LIMIT = 10;

/** Who asked for another run: the host's own recovery, the user, or a change in an outside condition. */
export type RetryTrigger = "automatic" | "user" | "external-change";

export type RetryClaim =
	/** The work moved on since the caller looked at it; this request was already served. */
	| { readonly kind: "stale" }
	/** No automatic attempt is left. */
	| { readonly kind: "exhausted" }
	/** The run may start; persist `budget` with it (undefined when the work never had one). */
	| { readonly kind: "claimed"; readonly budget: RetryBudget | undefined };

export function isRetryLimit(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_AUTOMATIC_RETRIES_LIMIT;
}

export function isRetryBudget(value: unknown): value is RetryBudget {
	if (typeof value !== "object" || value === null) return false;
	const record = value as Record<string, unknown>;
	return (
		isRetryLimit(record.maxAutomaticRetries) &&
		typeof record.automaticRetries === "number" &&
		Number.isSafeInteger(record.automaticRetries) &&
		record.automaticRetries >= 0
	);
}

/** Work persisted before budgets existed recovers with the default allowance. */
export function retryBudget(budget: RetryBudget | undefined): RetryBudget {
	return budget ?? { maxAutomaticRetries: DEFAULT_AUTOMATIC_RETRIES, automaticRetries: 0 };
}

export function canRetryAutomatically(budget: RetryBudget | undefined): boolean {
	const current = retryBudget(budget);
	return current.automaticRetries < current.maxAutomaticRetries;
}

/** Exponential backoff capped at 30s; a provider's Retry-After wins, capped at 60s. */
export function automaticRetryDelay(retries: number, providerDelay?: number): number {
	return providerDelay === undefined
		? Math.min(1_000 * 2 ** retries, 30_000)
		: Math.max(0, Math.min(providerDelay, 60_000));
}

/**
 * Claims one more run of a piece of work at the revision the caller observed.
 *
 * Only a claim at the current revision counts, so two requests raised by the same
 * failure consume the budget once. An automatic claim spends one retry; a user or
 * outside-change claim resets the count, because the cause of the failure changed.
 */
export function claimRetry(
	work: { readonly revision: number; readonly budget: RetryBudget | undefined },
	expectedRevision: number,
	trigger: RetryTrigger | undefined,
): RetryClaim {
	if (work.revision !== expectedRevision) return { kind: "stale" };
	if (trigger === undefined) return { kind: "claimed", budget: work.budget };
	if (trigger === "automatic" && !canRetryAutomatically(work.budget)) return { kind: "exhausted" };
	const current = retryBudget(work.budget);
	return {
		kind: "claimed",
		budget: { ...current, automaticRetries: trigger === "automatic" ? current.automaticRetries + 1 : 0 },
	};
}
