// @vitest-environment jsdom
import type { InstalledPlugin } from "@preload/api";
import type { PluginPermission } from "@vetta-org/plugin-sdk";
import { expect, it, vi } from "vitest";
import { PluginLocalContributions } from "./plugin-local-contributions";
import { createPluginUiApi } from "./plugin-ui-context";

it("only floats the conversation over tabs that asked for it", () => {
	vi.spyOn(console, "debug").mockImplementation(() => undefined);
	const permissions: PluginPermission[] = ["ui.slot.activity-tab"];
	const contributions = new PluginLocalContributions();
	const ui = createPluginUiApi({
		plugin: { id: "demo", name: "Demo", permissions, grantedPermissions: permissions } as unknown as InstalledPlugin,
		contributions,
		onChanged: () => {},
		disposers: [],
		agentContributions: { handlers: [] } as never,
		capabilitySessionId: "session-1",
	});
	ui.registerActivityTab({ id: "canvas", label: "Canvas", component: () => null, conversationDock: true });
	ui.registerActivityTab({ id: "history", label: "History", component: () => null });
	expect(contributions.activityTabs.map((tab) => [tab.id, tab.conversationDock])).toEqual([
		["canvas", true],
		["history", false],
	]);
});
