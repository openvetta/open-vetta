import { describe, expect, it } from "vitest";
import { pluginHandlerGenerationKey } from "./plugin-handler-generation-key.js";
import { findPluginHandler } from "./plugin-handler-lookup.js";

interface Entry {
	pluginId: string;
	contributionId: string;
	version: string;
}

function handlers(...entries: { pluginId?: string; tool: string; handlerId: string; activationId: string }[]) {
	return new Map<string, Entry>(
		entries.map(({ pluginId = "design", tool, handlerId, activationId }) => [
			pluginHandlerGenerationKey(pluginId, handlerId, activationId),
			{ pluginId, contributionId: tool, version: activationId },
		]),
	);
}

const request = { pluginId: "design", contributionId: "status", handlerId: "status:1", activationId: "before" };

describe("findPluginHandler", () => {
	it("keeps a running turn on its own handler while the plugin reloads inside the page", () => {
		const both = handlers(
			{ tool: "status", handlerId: "status:1", activationId: "before" },
			{ tool: "status", handlerId: "status:2", activationId: "after" },
		);
		expect(findPluginHandler(both, request)?.version).toBe("before");
	});

	it("continues on the new handler after the whole page reloaded", () => {
		const reloaded = handlers(
			{ tool: "create", handlerId: "create:2", activationId: "after" },
			{ tool: "status", handlerId: "status:2", activationId: "after" },
		);
		expect(findPluginHandler(reloaded, request)).toMatchObject({ contributionId: "status", version: "after" });
	});

	it("finds nothing once the plugin is off, even when another plugin has a tool of that id", () => {
		const others = handlers({ pluginId: "other", tool: "status", handlerId: "status:9", activationId: "after" });
		expect(findPluginHandler(others, request)).toBeUndefined();
	});
});
