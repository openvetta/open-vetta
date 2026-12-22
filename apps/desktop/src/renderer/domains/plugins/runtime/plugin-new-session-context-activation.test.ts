// @vitest-environment jsdom
import type { InstalledPlugin } from "@preload/api";
import type { PluginNewSessionContextContribution, PluginPermission } from "@vetta-org/plugin-sdk";
import { describe, expect, it } from "vitest";
import { PluginLocalContributions } from "./plugin-local-contributions";
import { createPluginUiApi } from "./plugin-ui-context";

const PERMISSIONS: PluginPermission[] = ["ui.slot.new-session-context"];

function registerContext(activateWhen: unknown) {
	const contributions = new PluginLocalContributions();
	const plugin = {
		id: "demo-plugin",
		name: "Demo",
		permissions: PERMISSIONS,
		grantedPermissions: PERMISSIONS,
	} as unknown as InstalledPlugin;
	const ui = createPluginUiApi({
		plugin,
		contributions,
		onChanged: () => {},
		disposers: [],
		agentContributions: { handlers: [] } as never,
		capabilitySessionId: "session-1",
	});
	const register = () =>
		ui.registerNewSessionContext({
			id: "context",
			label: "Context",
			activateWhen: activateWhen as PluginNewSessionContextContribution["activateWhen"],
			render: () => null,
		});
	return { contributions, register };
}

describe("new session context activation", () => {
	it("skips a context an older plugin activated only by team, without failing the plugin", () => {
		const { contributions, register } = registerContext({ teams: ["review-team"] });

		expect(register).not.toThrow();
		expect(contributions.newSessionContexts).toEqual([]);
	});

	it("skips a context an older plugin activated only by agent, without failing the plugin", () => {
		const { contributions, register } = registerContext({ agents: ["designer"] });

		expect(register).not.toThrow();
		expect(contributions.newSessionContexts).toEqual([]);
	});

	it("keeps a context that also declares a skill next to its agent condition", () => {
		const { contributions, register } = registerContext({ agents: ["designer"], skills: ["vetta-ui-design"] });

		register();

		expect(contributions.newSessionContexts.map((entry) => entry.id)).toEqual(["demo-plugin:context"]);
	});

	it("still refuses a context with no activation condition at all", () => {
		const { register } = registerContext({});

		expect(register).toThrow("at least one activation condition");
	});
});
