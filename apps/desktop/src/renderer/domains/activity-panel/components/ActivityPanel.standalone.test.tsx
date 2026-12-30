// @vitest-environment jsdom

import {
	activityPanelOpenAtom,
	activityPanelPreviewAvailableAtom,
	openActivityTabAtom,
	openUrlInActivityWorkspaceAtom,
} from "@shared/store/atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import { standaloneActivityActiveAtom } from "@shared/store/standalone-activity-atoms";
import { createActivityWorkspace } from "@shared/workspace/activity-workspace";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityPanel } from "./ActivityPanel";
import { StandaloneTabs } from "./StandaloneTabs";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("motion/react", () => {
	const motion = new Proxy({}, { get: () => ({ children }: { children: ReactNode }) => <div>{children}</div> });
	return {
		AnimatePresence: ({ children }: { children: ReactNode }) => children,
		LayoutGroup: ({ children }: { children: ReactNode }) => children,
		motion,
		useReducedMotion: () => true,
	};
});
vi.mock("./file-tab/FileTabContent", () => ({ FileTabContent: () => <input aria-label="file body" /> }));
vi.mock("./BrowserPanel", () => ({ BrowserPanel: () => <div>browser body</div> }));

class NoopResizeObserver {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}

const PROJECT = "/work/project";
const FILE_TAB = "activityPanel.tabs.file";
const workspace = createActivityWorkspace(PROJECT, PROJECT, ["runtime-1"]);

function setup(scope: string | null = "session-a") {
	const store = createStore();
	store.set(activityPanelOpenAtom, true);
	const tree = (nextScope: string | null) => (
		<Provider store={store}>
			<header>
				<StandaloneTabs sessionTitle={`title ${nextScope}`} />
			</header>
			<ActivityPanel workspace={workspace} pluginScenario="project" standaloneScope={nextScope} />
		</Provider>
	);
	const view = render(tree(scope));
	return { store, user: userEvent.setup(), switchTo: (next: string | null) => view.rerender(tree(next)) };
}

const header = () => within(screen.getByRole("banner"));
const headerTabs = () => header().queryAllByRole("tab").map((tab) => tab.textContent);
const selectedHeaderTab = () => header().getByRole("tab", { selected: true }).textContent;
const stage = () => document.querySelector<HTMLElement>("[data-activity-standalone-stage]");
const dock = () => document.querySelector<HTMLElement>("[data-activity-panel-dock]") as HTMLElement;

beforeEach(() => vi.stubGlobal("ResizeObserver", NoopResizeObserver));
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("activity panel standalone mode", () => {
	it("moves the selected tab into the header, switches with the session and docks back on close", async () => {
		const { user } = setup();
		expect(headerTabs()).toEqual([]);
		const content = await screen.findByLabelText("file body");
		await user.type(content, "draft");

		await user.click(screen.getByRole("button", { name: "standalone.enter" }));
		expect(headerTabs()).toEqual(["title session-a", FILE_TAB]);
		expect(selectedHeaderTab()).toBe(FILE_TAB);
		expect(stage()?.contains(content)).toBe(true);
		expect(dock().hasAttribute("inert")).toBe(true);
		expect(within(dock()).queryByText(FILE_TAB)).toBeNull();

		await user.click(header().getByRole("tab", { name: "title session-a" }));
		expect(stage()?.className).toBe("hidden");
		expect(dock().hasAttribute("inert")).toBe(false);
		expect(header().queryByRole("button", { name: /standalone.exit: title/ })).toBeNull();

		await user.click(header().getByRole("button", { name: `standalone.exit: ${FILE_TAB}` }));
		expect(headerTabs()).toEqual([]);
		expect(stage()).toBeNull();
		// 同一个实例搬回停靠面板并选中，输入过的内容还在。
		expect(dock().contains(content)).toBe(true);
		expect((content as HTMLInputElement).value).toBe("draft");
		expect(within(dock()).getByRole("tab", { selected: true }).textContent).toBe(FILE_TAB);
	});

	it("remembers the layout per session within one project", async () => {
		const { user, switchTo } = setup();
		await user.click(screen.getByRole("button", { name: "standalone.enter" }));

		switchTo("session-b");
		expect(headerTabs()).toEqual([]);
		expect(dock().hasAttribute("inert")).toBe(false);
		expect(within(dock()).getByRole("tab", { selected: true }).textContent).toBe(FILE_TAB);

		switchTo("session-a");
		expect(selectedHeaderTab()).toBe(FILE_TAB);
		await user.click(header().getByRole("tab", { name: "title session-a" }));
		switchTo("session-b");
		switchTo("session-a");
		expect(headerTabs()).toEqual(["title session-a", FILE_TAB]);
		expect(selectedHeaderTab()).toBe("title session-a");
	});

	it("keeps several tabs and falls back to the left neighbour when the front one closes", async () => {
		const { user, store } = setup();
		await user.click(screen.getByRole("button", { name: "standalone.enter" }));
		// 停靠面板被盖住时，打开链接的结果也要看得见。
		act(() => store.set(openUrlInActivityWorkspaceAtom, { workspaceId: PROJECT, url: "https://example.com" }));
		expect(headerTabs()).toEqual(["title session-a", FILE_TAB, "browser.tab"]);
		expect(selectedHeaderTab()).toBe("browser.tab");

		await user.click(header().getByRole("button", { name: "standalone.exit: browser.tab" }));
		expect(selectedHeaderTab()).toBe(FILE_TAB);
	});

	it("opens tabs in the dock while the session is in front, and reuses a standalone one", async () => {
		const { user, store } = setup();
		await user.click(screen.getByRole("button", { name: "standalone.enter" }));
		await user.click(header().getByRole("tab", { name: "title session-a" }));
		act(() => store.set(activityPanelOpenAtom, false));

		act(() => store.set(openActivityTabAtom, { workspaceId: PROJECT, key: "file" }));
		expect(selectedHeaderTab()).toBe(FILE_TAB);
		expect(store.get(activityPanelOpenAtom)).toBe(false);

		await user.click(header().getByRole("tab", { name: "title session-a" }));
		act(() => store.set(openActivityTabAtom, { workspaceId: PROJECT, key: "browser" }));
		expect(store.get(standaloneActivityActiveAtom)).toBeNull();
		expect(store.get(activityPanelOpenAtom)).toBe(true);
	});

	it("allows file previews at full width regardless of the dock width", async () => {
		const { user, store } = setup();
		expect(store.get(activityPanelPreviewAvailableAtom)).toBe(false);
		await user.click(screen.getByRole("button", { name: "standalone.enter" }));
		expect(store.get(activityPanelPreviewAvailableAtom)).toBe(true);
	});

	it("shows on the session tab that the hidden session is waiting for the user", async () => {
		const { user, store } = setup();
		await user.click(screen.getByRole("button", { name: "standalone.enter" }));
		act(() => store.set(pendingInteractionPathsAtom, new Map([["session-a", 1]])));
		expect(header().getByRole("img", { name: "standalone.sessionWaiting" })).toBeTruthy();
	});

	it("offers no full-screen button on pages without a session tab", () => {
		setup(null);
		expect(screen.queryByRole("button", { name: "standalone.enter" })).toBeNull();
	});
});
