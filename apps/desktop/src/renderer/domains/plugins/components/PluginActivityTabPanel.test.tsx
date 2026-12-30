// @vitest-environment jsdom
import type { RegisteredActivityTab } from "@shared/store/atoms";
import { pluginActivityTabsAtom } from "@shared/store/atoms";
import { chatDockModeAtom } from "@shared/store/chat-dock-atoms";
import { standaloneActivityByScopeAtom, standaloneActivityHostAtom } from "@shared/store/standalone-activity-atoms";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useActivityTab } from "@vetta-org/plugin-sdk";
import { createStore, Provider } from "jotai";
import { expect, it } from "vitest";
import { PluginActivityTabPanel } from "./PluginActivityTabPanel";

function Panel(): JSX.Element {
	const { setConversationDockVisible } = useActivityTab();
	return (
		<button type="button" onClick={() => setConversationDockVisible(false)}>
			hide
		</button>
	);
}

it("lets a panel hide its own conversation, and brings it back once the panel is gone", async () => {
	const key = "plugin:design:canvas" as const;
	const tab = {
		pluginId: "design",
		tabId: "canvas",
		component: Panel,
		conversationDock: {},
	} as unknown as RegisteredActivityTab;
	const store = createStore();
	store.set(pluginActivityTabsAtom, [tab]);
	store.set(standaloneActivityHostAtom, {
		scope: "a",
		workspaceId: "/work",
		tabs: [{ key, label: "Canvas" }],
		offBar: [],
	});
	store.set(standaloneActivityByScopeAtom, new Map([["a", { enabled: true, keys: [key], active: key }]]));
	const view = render(
		<Provider store={store}>
			<PluginActivityTabPanel tab={tab} cwd="/work" active layout="standalone" />
		</Provider>,
	);
	expect(store.get(chatDockModeAtom)).toBe("composer");

	await userEvent.click(screen.getByRole("button", { name: "hide" }));
	expect(store.get(chatDockModeAtom)).toBeNull();

	view.unmount();
	expect(store.get(chatDockModeAtom)).toBe("composer");
});
