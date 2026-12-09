import { ActionRpcError, type ActionRpcRuntime } from "@vetta/action-rpc";
import { getAppLogger } from "../logger.js";
import type { AppActionRuntime } from "./runtime.js";
import { ActionError, type JsonValue } from "./types.js";

const log = getAppLogger("action-rpc");

async function toActionRpcResult<T>(operation: () => Promise<T> | T): Promise<T> {
	try {
		return await operation();
	} catch (error) {
		if (error instanceof ActionError) {
			throw new ActionRpcError(error.code, error.message, error.details);
		}
		log.error("action RPC failed", error);
		throw error;
	}
}

/**
 * In-process callers (the agent's action tool) get a declined approval back as an ordinary
 * `status: "rejected"` result whose message tells the model to stop. Over RPC the callers are CLIs
 * that only treat errors as failure, so a rejection that arrives as success reads as "done"
 * (`vetta-plugin-cli add` printed "Plugin installed." after the user clicked Reject).
 */
function failIfRejected(result: JsonValue): JsonValue {
	if (typeof result !== "object" || result === null || Array.isArray(result) || result.status !== "rejected") {
		return result;
	}
	const message = typeof result.message === "string" ? result.message : "The user rejected this action in Vetta.";
	throw new ActionRpcError("ACTION_REJECTED", message, {
		...(typeof result.actionId === "string" ? { actionId: result.actionId } : {}),
	});
}

export function createActionRpcRuntime(runtime: AppActionRuntime): ActionRpcRuntime {
	return {
		search: (options) => toActionRpcResult(() => runtime.search(options)),
		describe: (actionId) => toActionRpcResult(() => runtime.describe(actionId)),
		run: async (actionId, input, context): Promise<JsonValue> =>
			failIfRejected(
				await toActionRpcResult(() =>
					runtime.run(actionId, input ?? {}, {
						source: "local-server",
						requestId: context.requestId,
						signal: context.signal,
					}),
				),
			),
	};
}
