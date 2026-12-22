import { isAbsolute, relative, resolve } from "node:path";
import type { SessionExecutionMode } from "@vetta/runtime-core";
import type { WorkerKind } from "@vetta/runtime-swarm";
import { evaluatePlanModeToolCall } from "../../features/plan-mode/index.js";
import type {
	CodingAgentToolInterceptor,
	ToolInterceptionBeforeResult,
	ToolInterceptionContext,
} from "../../interception/tool/contracts.js";
import { persistentBrowserProfilesOf } from "./browser-profile-commands.js";
import { createDangerousCommandFlagInterceptor } from "./dangerous-command-flags.js";
import { type HeavyCommandSlots, isHeavyCommand } from "./heavy-commands.js";
import type { SwarmBrowserProfile } from "./swarm-browser-profiles.js";
import { SWARM_TOOL_PHASES } from "./swarm-tool-phases.js";
import { copyOfCommand, type VerifiableCopy, verifierCommandHint } from "./verifier-commands.js";

/** The file tools that write; both name their target as `path`. */
const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set(["write", "edit"]);
const COMMAND_TOOL_NAMES: ReadonlySet<string> = new Set(["bash", "shell"]);

interface HeldSlot {
	readonly release: () => void;
}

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
	/** Told each time the worker starts a background command. */
	readonly onBackgroundCommand?: () => void;
	/**
	 * Resolves once the worker holds a persistent browser profile for the rest of its turn, or says
	 * why it cannot; asked before a command that opens one runs.
	 */
	readonly holdBrowserProfile?: (
		profile: SwarmBrowserProfile,
	) => Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }>;
	/** Builds and test suites run in the foreground wait here for their turn. */
	readonly heavyCommands?: HeavyCommandSlots;
	/** Set for a verifier: where its commands start, and the working copies it may run them in. */
	readonly verifier?: {
		readonly cwd: string;
		readonly readCopies: () => readonly VerifiableCopy[];
	};
}

/**
 * The checks the swarm runs on each tool call of one worker, before the call does anything:
 * - read-only workers and verifiers follow Plan mode's read-only rules, commands included, except
 *   that a verifier may run any command inside a worker's working copy;
 * - a worker under write claims writes files only inside its own claims;
 * - in full-access mode no command may pass a flag from the user's dangerous-flag list;
 * - a command that opens a persistent browser profile waits until the worker holds that profile;
 * - a build or test suite waits for a slot, and gives it back when the command returns.
 */
export function createSwarmWorkerToolGate(options: SwarmWorkerToolGateOptions): CodingAgentToolInterceptor {
	const flags = createDangerousCommandFlagInterceptor({
		flags: options.dangerousCommandFlags,
		readExecutionMode: () => options.executionMode,
	});
	const check = async (context: ToolInterceptionContext): Promise<ToolInterceptionBeforeResult | undefined> => {
		const flagged = await flags.before?.(context);
		if (flagged) return flagged;
		const { tool, input } = context;
		if (options.kind !== "general") {
			const verifier = options.verifier;
			const command = typeof input.command === "string" ? input.command : "";
			const copies = verifier && COMMAND_TOOL_NAMES.has(tool.name) ? verifier.readCopies() : undefined;
			if (verifier && copies && copyOfCommand(command, verifier.cwd, copies)) return undefined;
			const verdict = evaluatePlanModeToolCall(tool.name, input, "swarm-reader");
			if (verdict.allowed) return undefined;
			return { block: { reason: copies ? `${verdict.reason}\n${verifierCommandHint(copies)}` : verdict.reason } };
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
	};
	return {
		async before(context): Promise<ToolInterceptionBeforeResult | undefined> {
			const blocked = await check(context);
			if (blocked || !COMMAND_TOOL_NAMES.has(context.tool.name)) return blocked;
			const command = typeof context.input.command === "string" ? context.input.command : "";
			for (const profile of options.holdBrowserProfile ? persistentBrowserProfilesOf(command) : []) {
				const held = await options.holdBrowserProfile?.(profile);
				if (held && !held.ok) return { block: { reason: held.error } };
			}
			if (context.input.run_in_background === true) {
				options.onBackgroundCommand?.();
				return undefined;
			}
			if (!options.heavyCommands || !isHeavyCommand(command)) return undefined;
			const { signal, reportPhase } = context.request;
			let waited = false;
			const release = await options.heavyCommands.acquire(signal, () => {
				waited = true;
				reportPhase?.(SWARM_TOOL_PHASES.commandQueued);
			});
			if (waited) reportPhase?.(SWARM_TOOL_PHASES.commandRunning);
			return { state: { release } satisfies HeldSlot };
		},
		async after({ state }) {
			(state as HeldSlot | undefined)?.release();
			return undefined;
		},
		async onError({ state }) {
			(state as HeldSlot | undefined)?.release();
			return undefined;
		},
	};
}
