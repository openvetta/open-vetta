import type { PluginStorageEncoding } from "@vetta-org/plugin-sdk";
import type { PluginRemoteCallRequest, PluginRemoteCallResult } from "../../../../shared/plugin-remote-views-ipc";
import { getLivePluginContext } from "./plugin-live-contexts";

/** What a phone's plugin view host may do with a plugin's storage (ADR-0173), run on the plugin's live `ctx`. */
export async function runRemotePluginCall(request: PluginRemoteCallRequest): Promise<PluginRemoteCallResult> {
	const ctx = getLivePluginContext(request.pluginId);
	if (!ctx) return { ok: false, code: "inactive", message: `Plugin is not active: ${request.pluginId}` };
	const [first, second, third] = request.args;
	try {
		switch (request.method) {
			case "storage.list":
				// A phone sends JSON, where an omitted prefix may arrive as null.
				if (first !== undefined && first !== null && typeof first !== "string") return invalidArguments();
				return { ok: true, value: await ctx.storage.list(first ?? undefined) };
			case "storage.readFile":
				if (typeof first !== "string" || !isEncoding(second)) return invalidArguments();
				return { ok: true, value: await ctx.storage.readFile(first, second) };
			case "storage.writeFile":
				if (typeof first !== "string" || typeof second !== "string" || !isEncoding(third))
					return invalidArguments();
				return { ok: true, value: await ctx.storage.writeFile(first, second, third) };
		}
	} catch (error) {
		return { ok: false, code: "failed", message: error instanceof Error ? error.message : String(error) };
	}
}

function isEncoding(value: unknown): value is PluginStorageEncoding {
	return value === "utf8" || value === "base64";
}

function invalidArguments(): PluginRemoteCallResult {
	return { ok: false, code: "failed", message: "Invalid arguments" };
}

/** Answers the desktop's relayed `plugin.call` requests; the returned function stops listening. */
export function startRemotePluginCallListener(): () => void {
	return window.vetta.plugins.onRemoteCall((request) => {
		void runRemotePluginCall(request).then((result) =>
			window.vetta.plugins.respondRemoteCall(request.requestId, result),
		);
	});
}

/**
 * Publishes which tools have a plugin view, so phones can show them. Called on every slot
 * republish; only a changed list crosses to the main process.
 */
export function createRemoteViewSlotPublisher(): (
	slots: readonly { toolName: string; pluginId: string; foldable?: boolean }[],
) => void {
	let lastKey: string | undefined;
	return (slots) => {
		const list = slots.filter((slot) => !slot.foldable).map(({ toolName, pluginId }) => ({ toolName, pluginId }));
		const key = JSON.stringify(list);
		if (key === lastKey) return;
		lastKey = key;
		void window.vetta.plugins.setRemoteViewSlots(list);
	};
}
