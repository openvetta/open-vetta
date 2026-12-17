import { isAbsolute, relative, resolve } from "node:path";
import type { SessionExecutionMode } from "@vetta/runtime-core";
import type { WorkerKind } from "@vetta/runtime-swarm";
import { evaluatePlanModeToolCall } from "../../features/plan-mode/index.js";
import type { CodingAgentToolInterceptor, ToolInterceptionBeforeResult } from "../../interception/tool/contracts.js";
import { createDangerousCommandFlagInterceptor } from "./dangerous-command-flags.js";

/** The file tools that write; both name their target as `path`. */
const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set(["write", "edit"]);

export interface SwarmWorkerToolGateOptions {
	readonly kind: WorkerKind;
	/** The mode the worker's tools run in, fixed when its session opened. */
	readonly executionMode: SessionExecutionMode | undefined;
	readonly dangerousCommandFlags: readonly string[];
	/** Set for a general worker sharing the coordinator's directory under write claims. */
	readonly claims?: {
		readonly cwd: string;
		/** Whether this worker claimed `path`, relative to `cwd`. */
		readonly allows: (path: string) => boolean;
	};
}

/**
 * The checks the swarm runs on each tool call of one worker, before the call does anything:
 * - read-only workers and verifiers follow Plan mode's read-only rules, commands included;
 * - a worker under write claims writes files only inside its own claims;
 * - in full-access mode no command may pass a flag from the user's dangerous-flag list.
 */
export function createSwarmWorkerToolGate(options: SwarmWorkerToolGateOptions): CodingAgentToolInterceptor {
	const flags = createDangerousCommandFlagInterceptor({
		flags: options.dangerousCommandFlags,
		readExecutionMode: () => options.executionMode,
	});
	return {
		async before(context): Promise<ToolInterceptionBeforeResult | undefined> {
			const flagged = await flags.before?.(context);
			if (flagged) return flagged;
			const { tool, input } = context;
			if (options.kind !== "general") {
				const verdict = evaluatePlanModeToolCall(tool.name, input, "swarm-reader");
				return verdict.allowed ? undefined : { block: { reason: verdict.reason } };
			}
			if (options.claims && WRITE_TOOL_NAMES.has(tool.name)) {
				const target = typeof input.path === "string" ? input.path : "";
				const path = relative(options.claims.cwd, resolve(options.claims.cwd, target));
				if (!path || path.startsWith("..") || isAbsolute(path) || !options.claims.allows(path)) {
					return {
						block: {
							reason:
								`${target || "This path"} is not inside your write claims, so ${tool.name} was blocked. ` +
								"Claim it with swarm_claim first; if another worker holds it, ask that worker on the board.",
						},
					};
				}
			}
			return undefined;
		},
	};
}
