import { pluginHandlerGenerationKey } from "./plugin-handler-generation-key.js";
import type { PluginHandlerContribution } from "./plugin-host-bridge-runtime-state.js";

export interface PluginHandlerRequest extends PluginHandlerContribution {
	handlerId: string;
	activationId?: string;
}

/**
 * The handler a running turn asks for. A turn keeps the handler ids it started with, and a plugin that
 * reloads inside the page keeps its old handlers until that turn ends, so the exact id is found then.
 * Reloading the whole page drops every handler and registers new ones under new ids: only then does the
 * exact id miss, and the same contribution's newest handler takes over.
 */
export function findPluginHandler<T extends PluginHandlerContribution>(
	handlers: ReadonlyMap<string, T>,
	request: PluginHandlerRequest,
): T | undefined {
	const exact = handlers.get(pluginHandlerGenerationKey(request.pluginId, request.handlerId, request.activationId));
	if (exact) return exact;
	let newest: T | undefined;
	for (const entry of handlers.values()) {
		if (entry.pluginId === request.pluginId && entry.contributionId === request.contributionId) newest = entry;
	}
	return newest;
}
