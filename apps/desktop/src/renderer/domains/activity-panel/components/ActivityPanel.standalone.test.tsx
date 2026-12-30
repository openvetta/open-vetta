// @vitest-environment jsdom

import {
	activityPanelOpenAtom,
	activityPanelPreviewAvailableAtom,
	activityPanelResizingAtom,
	activityPanelWidthAtom,
	exitStandaloneModeAtom,
	hiddenActivityTabsAtom,
	openActivityTabAtom,
	openUrlInActivityWorkspaceAtom,
	pluginActivityTabsAtom,
} from "@shared/store/atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import { createActivityWorkspace } from "@shared/workspace/activity-workspace";
import { useActivityTab } from "@vetta-org/plugin-sdk";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { type ReactNode, useState } from "react";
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
const SESSION_TAB = "standalone.session";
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
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const enter = () => screen.getByRole("button", { name: "standalone.enter" });
const addFromMenu = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
	await user.click(header().getByRole("button", { name: "standalone.add" }));
	await user.click(await screen.findByRole("menuitem", { name }));
};

describe("activity panel standalone mode", () => {
	it("switches the whole page to tabs and back to the split layout without losing content", async () => {
		const { user, store } = setup();
		expect(headerTabs()).toEqual([]);
		const content = await screen.findByLabelText("file body");
		await user.type(content, "draft");

		await user.click(enter());
		expect(headerTabs()).toEqual([SESSION_TAB, FILE_TAB]);
		expect(selectedHeaderTab()).toBe(FILE_TAB);
		expect(stage()?.contains(content)).toBe(true);

		// 会话标签里只有对话，右侧面板不在。
		await user.click(header().getByRole("tab", { name: SESSION_TAB }));
		expect(stage()?.className).toBe("hidden");
		expect(dock().dataset.activityPanelDock).toBe("closed");
		expect(within(dock()).queryAllByRole("tab")).toEqual([]);
		expect(header().queryByRole("button", { name: `standalone.close: ${SESSION_TAB}` })).toBeNull();

		await user.click(header().getByRole("tab", { name: FILE_TAB }));
		act(() => store.set(exitStandaloneModeAtom));
		expect(headerTabs()).toEqual([]);
		expect(dock().dataset.activityPanelDock).toBe("open");
		// 同一个实例搬回右侧面板，输入过的内容还在。
		expect(dock().contains(content)).toBe(true);
		expect((content as HTMLInputElement).value).toBe("draft");
		expect(within(dock()).getByRole("tab", { selected: true }).textContent).toBe(FILE_TAB);
	});

	it("adds further tabs from the plus menu and stays in tabs after closing them all", async () => {
		const { user } = setup();
		await user.click(enter());
		await addFromMenu(user, "browser.tab");
		expect(headerTabs()).toEqual([SESSION_TAB, FILE_TAB, "browser.tab"]);
		expect(selectedHeaderTab()).toBe("browser.tab");

		await user.click(header().getByRole("button", { name: "standalone.close: browser.tab" }));
		expect(selectedHeaderTab()).toBe(FILE_TAB);
		await user.click(header().getByRole("button", { name: `standalone.close: ${FILE_TAB}` }));
		expect(headerTabs()).toEqual([SESSION_TAB]);
		expect(dock().dataset.activityPanelDock).toBe("closed");

		await addFromMenu(user, FILE_TAB);
		expect(headerTabs()).toEqual([SESSION_TAB, FILE_TAB]);
	});

	it("adds a tab the user had hidden from the panel", async () => {
		const { user, store } = setup();
		act(() => store.set(hiddenActivityTabsAtom, new Map([[PROJECT, ["browser"]]])));
		await user.click(enter());
		await addFromMenu(user, "browser.tab");
		expect(selectedHeaderTab()).toBe("browser.tab");
	});

	it("remembers layout, tabs and selection per session within one project", async () => {
		const { user, switchTo } = setup();
		await user.click(enter());
		await addFromMenu(user, "browser.tab");

		switchTo("session-b");
		expect(headerTabs()).toEqual([]);
		expect(dock().dataset.activityPanelDock).toBe("open");

		switchTo("session-a");
		expect(headerTabs()).toEqual([SESSION_TAB, FILE_TAB, "browser.tab"]);
		expect(selectedHeaderTab()).toBe("browser.tab");
		await user.click(header().getByRole("tab", { name: SESSION_TAB }));
		switchTo("session-b");
		switchTo("session-a");
		expect(selectedHeaderTab()).toBe(SESSION_TAB);
	});

	it("reorders tabs by dragging without switching to the dragged one, and remembers the order", async () => {
		const { user, switchTo } = setup();
		await user.click(enter());
		await addFromMenu(user, "browser.tab");
		// jsdom 没有 PointerEvent，不顶替的话坐标会丢。
		vi.stubGlobal("PointerEvent", MouseEvent);
		// jsdom 没有布局：按当前 DOM 顺序给每个标签 100px。
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
			const left = this.dataset.tabkey ? Array.from(this.parentElement?.children ?? []).indexOf(this) * 100 : 0;
			return new DOMRect(left, 0, this.dataset.tabkey ? 100 : 1000, 28);
		});
		const cell = (name: string) => header().getByRole("tab", { name }).parentElement as HTMLElement;
		const startDrag = () => {
			fireEvent.pointerDown(header().getByRole("tab", { name: FILE_TAB }), { button: 0, clientX: 50, clientY: 10 });
			fireEvent.pointerMove(window, { clientX: 130, clientY: 10 });
			// 被拖的跟着指针走，旁边的滑开让位。
			expect(cell(FILE_TAB).style.transform).toBe("translateX(80px)");
			expect(cell("browser.tab").style.transform).toBe("translateX(-108px)");
		};
		const settled = () => waitFor(() => expect(cell(FILE_TAB).style.transform).toBe(""));

		startDrag();
		fireEvent.keyDown(window, { key: "Escape" });
		await settled();
		expect(headerTabs()).toEqual([SESSION_TAB, FILE_TAB, "browser.tab"]);

		startDrag();
		fireEvent.pointerUp(window, { clientX: 130, clientY: 10 });
		fireEvent.click(header().getByRole("tab", { name: FILE_TAB }));
		await settled();
		expect(headerTabs()).toEqual([SESSION_TAB, "browser.tab", FILE_TAB]);
		expect(selectedHeaderTab()).toBe("browser.tab");

		switchTo("session-b");
		switchTo("session-a");
		expect(headerTabs()).toEqual([SESSION_TAB, "browser.tab", FILE_TAB]);
	});

	it("restores earlier tabs when entering again", async () => {
		const { user, store } = setup();
		await user.click(enter());
		await addFromMenu(user, "browser.tab");
		act(() => store.set(exitStandaloneModeAtom));
		expect(within(dock()).getByRole("tab", { selected: true }).textContent).toBe("browser.tab");
		await user.click(enter());
		expect(headerTabs()).toEqual([SESSION_TAB, FILE_TAB, "browser.tab"]);
	});

	it("opens links as a tab, and leaves the conversation in front for unattended opens", async () => {
		const { user, store } = setup();
		await user.click(enter());
		await user.click(header().getByRole("tab", { name: SESSION_TAB }));

		act(() => store.set(openActivityTabAtom, { workspaceId: PROJECT, key: "browser", focus: false }));
		expect(headerTabs()).toEqual([SESSION_TAB, FILE_TAB, "browser.tab"]);
		expect(selectedHeaderTab()).toBe(SESSION_TAB);

		act(() => store.set(openUrlInActivityWorkspaceAtom, { workspaceId: PROJECT, url: "https://example.com" }));
		expect(selectedHeaderTab()).toBe("browser.tab");
	});

	it("allows file previews at full width regardless of the dock width", async () => {
		const { user, store } = setup();
		expect(store.get(activityPanelPreviewAvailableAtom)).toBe(false);
		await user.click(enter());
		expect(store.get(activityPanelPreviewAvailableAtom)).toBe(true);
	});

	it("shows on the session tab that the hidden session is waiting for the user", async () => {
		const { user, store } = setup();
		await user.click(enter());
		act(() => store.set(pendingInteractionPathsAtom, new Map([["session-a", 1]])));
		expect(header().getByRole("img", { name: "standalone.sessionWaiting" })).toBeTruthy();
	});

	it("tells a plugin tab which layout it is in, without remounting it", async () => {
		const { user, store } = setup();
		function PluginPanel() {
			const { active, layout } = useActivityTab();
			const [mountedIn] = useState(layout);
			return <output aria-label="plugin layout">{`${layout} ${active ? "active" : "idle"}, mounted ${mountedIn}`}</output>;
		}
		act(() => {
			store.set(pluginActivityTabsAtom, [
				{ pluginId: "demo", pluginName: "Demo", tabId: "main", label: "Demo", component: PluginPanel, scope_use: ["project"] },
			]);
			store.set(openActivityTabAtom, { workspaceId: PROJECT, key: "plugin:demo:main" });
		});
		const layout = () => screen.getByLabelText("plugin layout").textContent;
		await screen.findByLabelText("plugin layout");
		expect(layout()).toBe("docked active, mounted docked");

		await user.click(enter());
		expect(layout()).toBe("standalone active, mounted docked");
		await user.click(header().getByRole("tab", { name: SESSION_TAB }));
		expect(layout()).toBe("standalone idle, mounted docked");

		act(() => store.set(exitStandaloneModeAtom));
		expect(layout()).toContain("docked");
	});

	it("enters by pausing at the widest and pulling further, then returns to the width before the drag", async () => {
		const { store } = setup();
		await screen.findByLabelText("file body");
		const before = store.get(activityPanelWidthAtom);
		let now = 1000;
		vi.spyOn(performance, "now").mockImplementation(() => now);
		let frame: FrameRequestCallback | null = null;
		vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
			frame = callback;
			return 1;
		});
		vi.stubGlobal("cancelAnimationFrame", () => {
			frame = null;
		});
		const moveTo = (clientX: number) =>
			act(() => {
				document.dispatchEvent(new MouseEvent("pointermove", { clientX }));
				const run = frame;
				frame = null;
				run?.(now);
			});
		const handle = dock().querySelector('[data-resize-handle="left"]') as HTMLElement;
		const hint = () => screen.getByText("standalone.pullHint");

		fireEvent(handle, new MouseEvent("pointerdown", { bubbles: true, clientX: 5000 }));
		// 一把甩到头只会停在最宽。
		moveTo(0);
		expect(headerTabs()).toEqual([]);
		expect(hint().dataset.visible).toBe("true");

		now += 400;
		moveTo(-100);
		expect(selectedHeaderTab()).toBe(FILE_TAB);
		// 不用松手拖拽就已结束，也没把最宽记成用户宽度。
		expect(document.documentElement.hasAttribute("data-resizing")).toBe(false);
		expect(store.get(activityPanelResizingAtom)).toBe(false);
		expect(store.get(activityPanelWidthAtom)).toBe(before);

		act(() => store.set(exitStandaloneModeAtom));
		expect(dock().style.width).toBe(`${before}px`);
		expect((dock().firstElementChild as HTMLElement).style.width).toBe(`${before}px`);
	});

	it("offers no standalone mode on pages without a session", () => {
		setup(null);
		expect(screen.queryByRole("button", { name: "standalone.enter" })).toBeNull();
	});
});
