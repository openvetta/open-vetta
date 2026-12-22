import type { SwarmContext, SwarmDecision, SwarmState } from "@vetta/runtime-swarm";

/**
 * How the parts of one swarm runtime reach its kernel state. The runtime owns the state; the
 * other parts read it and change it only by handing the runtime a rule's decision.
 */
export interface SwarmKernelAccess {
	readonly state: () => SwarmState;
	readonly ctx: () => SwarmContext;
	/** Adopts the decision; resolves once its records are written and its wakes started. */
	readonly apply: (decision: SwarmDecision) => Promise<void>;
	readonly report: (error: unknown, operation: string) => void;
}
