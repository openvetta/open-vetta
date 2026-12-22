import type { RuntimeDocumentParticipant } from "@vetta/runtime-core";
import type { AgentFeatureDefinition } from "@vetta/runtime-core/kernel";
import {
	defineSessionExtensionService,
	type SessionExtensionDefinition,
	type SessionExtensionEndpointContribution,
	type SessionExtensionEndpointToken,
	sessionExtensionObservation,
} from "@vetta/runtime-core/session-extensions";
import type { CodingAgentSwarmRuntime } from "./runtime.js";
import {
	CODING_AGENT_SWARM_BOARD_PAGE,
	CODING_AGENT_SWARM_DIRECT_MESSAGE,
	CODING_AGENT_SWARM_END,
	CODING_AGENT_SWARM_EXTENSION_ID,
	CODING_AGENT_SWARM_HOLD_BROWSER_PROFILE,
	CODING_AGENT_SWARM_READ_EARLIER,
	CODING_AGENT_SWARM_READ_VIEW,
	CODING_AGENT_SWARM_RESTORE_DISCARD,
	CODING_AGENT_SWARM_RESUME_AFTER_RESTART,
	CODING_AGENT_SWARM_UNDO_LANDING,
	CODING_AGENT_SWARM_VIEW_OBSERVATION,
} from "./swarm-session-extension-contract.js";

export interface CodingAgentSwarmRuntimeOwner {
	attach(runtime: CodingAgentSwarmRuntime): void;
	read(): CodingAgentSwarmRuntime | undefined;
}

export const CODING_AGENT_SWARM_RUNTIME_OWNER = defineSessionExtensionService<CodingAgentSwarmRuntimeOwner>(
	CODING_AGENT_SWARM_EXTENSION_ID,
	"runtime-owner",
);

/**
 * Owns the coordinator session's swarm runtime: its records in the conversation document and the
 * endpoints the host calls for reads and user actions. The context assembly attaches the runtime
 * once the model and child-session ports exist.
 */
export function createCodingAgentSwarmSessionExtension(): SessionExtensionDefinition {
	return {
		id: CODING_AGENT_SWARM_EXTENSION_ID,
		async create() {
			let runtime: CodingAgentSwarmRuntime | undefined;
			const owner: CodingAgentSwarmRuntimeOwner = {
				attach(next) {
					if (runtime) throw new Error("Coding Agent swarm runtime is already attached");
					runtime = next;
				},
				read: () => runtime,
			};
			const participant: RuntimeDocumentParticipant = {
				initialize: (document, context) => requireRuntime(runtime).initialize(document, context),
				onDocumentChanged: () => requireRuntime(runtime).onDocumentChanged(),
				onSessionEvent: (event) => requireRuntime(runtime).onSessionEvent(event),
			};
			const feature: AgentFeatureDefinition = {
				id: "coding-agent-swarm",
				prepare: async () => ({
					contribute: async () => ({ tools: requireRuntime(runtime).readTools() }),
					dispose: async () => {},
				}),
			};
			return {
				contributions: [
					{ kind: "service", token: CODING_AGENT_SWARM_RUNTIME_OWNER, value: owner },
					{ kind: "agent-feature", feature },
					{ kind: "document-participant", participant },
					{
						kind: "initial-observation-source",
						source: {
							id: `${CODING_AGENT_SWARM_EXTENSION_ID}.initial-state`,
							read: () => {
								const view = runtime?.readView() ?? null;
								return view ? [sessionExtensionObservation(CODING_AGENT_SWARM_VIEW_OBSERVATION, view)] : [];
							},
						},
					},
					endpoint(CODING_AGENT_SWARM_READ_VIEW, () => requireRuntime(runtime).readView()),
					endpoint(CODING_AGENT_SWARM_READ_EARLIER, ({ swarmId }) => requireRuntime(runtime).readEarlier(swarmId)),
					endpoint(CODING_AGENT_SWARM_BOARD_PAGE, (query) => requireRuntime(runtime).readBoard(query)),
					endpoint(CODING_AGENT_SWARM_DIRECT_MESSAGE, (input) => requireRuntime(runtime).sendDirectMessage(input)),
					endpoint(CODING_AGENT_SWARM_END, ({ choice }) => requireRuntime(runtime).end(choice)),
					endpoint(CODING_AGENT_SWARM_RESUME_AFTER_RESTART, ({ decision }) =>
						requireRuntime(runtime).resumeAfterRestart(decision),
					),
					endpoint(CODING_AGENT_SWARM_UNDO_LANDING, ({ landingId }) =>
						requireRuntime(runtime).undoLanding(landingId),
					),
					endpoint(CODING_AGENT_SWARM_RESTORE_DISCARD, ({ landingId }) =>
						requireRuntime(runtime).restoreDiscard(landingId),
					),
					endpoint(CODING_AGENT_SWARM_HOLD_BROWSER_PROFILE, (input) =>
						requireRuntime(runtime).holdBrowserProfile(input),
					),
				],
				async dispose() {
					const owned = runtime;
					await owned?.dispose();
					if (runtime === owned) runtime = undefined;
				},
			};
		},
	};
}

function endpoint<Input, Output>(
	token: SessionExtensionEndpointToken<Input, Output>,
	handle: (input: Input) => Promise<Output> | Output,
): SessionExtensionEndpointContribution<Input, Output> {
	return { kind: "endpoint", token, handle };
}

function requireRuntime(runtime: CodingAgentSwarmRuntime | undefined): CodingAgentSwarmRuntime {
	if (!runtime) throw new Error("Coding Agent swarm runtime has not been attached");
	return runtime;
}
