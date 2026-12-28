// @vitest-environment jsdom
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import { runningSessionPathsAtom } from "@shared/store/running-sessions-atoms";
import { sessionsMapAtom } from "@shared/store/atoms";
import { INITIAL_SPACES, spacesAtom } from "@shared/store/spaces";
import project from "@/shared/i18n/locales/en/project.json";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { createStore, Provider } from "jotai";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpaceEditorDialog } from "../SpaceEditorDialog";
import { SpaceSwitcher } from "./SpaceSwitcher";

const i18n = createInstance();
await i18n.init({ lng: "en", fallbackLng: "en", resources: { en: { project } } });

const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({
	useLocation: () => "/",
	useNavigate: () => navigate,
}));

beforeEach(() => {
	navigate.mockClear();
	localStorage.removeItem("vetta.desktop-spaces.v1");
	vi.stubGlobal("ResizeObserver", class {
		observe() {}
		unobserve() {}
		disconnect() {}
	});
	const subscribe = () => () => {};
	vi.stubGlobal("vetta", {
		config: {
			get: async () => ({ projects: [], shortcuts: { bindings: {} } }),
			set: async () => {},
			onShortcutsChanged: subscribe,
		},
		session: { listSessions: async () => [] },
	});
});

afterEach(() => {
	cleanup();
	localStorage.removeItem("vetta.desktop-spaces.v1");
	vi.unstubAllGlobals();
});

/** 挂上切换器与它要打开的新建/编辑对话框，并铺好 `spaceCount` 个自定义工作空间。 */
function renderSwitcher(
	spaceCount: number,
	activity: { running?: string[]; waiting?: Record<string, number> } = {},
) {
	const store = createStore();
	store.set(spacesAtom, {
		...INITIAL_SPACES,
		spaces: Array.from({ length: spaceCount }, (_, index) => ({
			id: `space-${index}`,
			name: `Space ${index + 1}`,
			icon: { kind: "solar" as const, value: "star" as const },
		})),
	});
	store.set(runningSessionPathsAtom, new Set(activity.running ?? []));
	store.set(pendingInteractionPathsAtom, new Map(Object.entries(activity.waiting ?? {})));
	render(
		<I18nextProvider i18n={i18n}>
			<Provider store={store}>
				<SpaceSwitcher />
				<SpaceEditorDialog />
			</Provider>
		</I18nextProvider>,
	);
	return { store, pill: () => screen.getByRole("button", { name: /^Workspaces/ }) };
}

describe("SpaceSwitcher", () => {
	it("胶囊显示当前工作空间，从菜单切换后跟着变", async () => {
		const user = userEvent.setup();
		const { store, pill } = renderSwitcher(2);
		expect(pill().textContent).toBe("Main");

		await user.click(pill());
		const menu = await screen.findByRole("menu");
		expect(within(menu).getAllByRole("menuitemradio").map((row) => row.getAttribute("aria-label"))).toEqual([
			"Main",
			"Space 1",
			"Space 2",
		]);
		expect(within(menu).getByRole("menuitemradio", { checked: true }).getAttribute("aria-label")).toBe("Main");

		await user.click(within(menu).getByRole("menuitemradio", { name: "Space 2" }));
		await waitFor(() => expect(pill().textContent).toBe("Space 2"));
		expect(store.get(spacesAtom).selected).toBe("space-1");
		await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
	});

	it("在菜单里拖动或按 Alt+↑/↓ 调整顺序，菜单不关闭，主工作空间固定在最前", async () => {
		const user = userEvent.setup();
		const { store, pill } = renderSwitcher(3);
		await user.click(pill());
		const menu = await screen.findByRole("menu");
		const row = (name: string): HTMLElement => within(menu).getByRole("menuitemradio", { name });
		const order = (): (string | null)[] =>
			within(menu).getAllByRole("menuitemradio").map((item) => item.getAttribute("aria-label"));

		const dataTransfer = { setData: () => {}, effectAllowed: "", dropEffect: "" };
		expect(row("Main").draggable).toBe(false);
		fireEvent.dragStart(row("Space 3"), { dataTransfer });
		fireEvent.dragOver(row("Space 1"), { dataTransfer, clientY: 0 });
		fireEvent.drop(row("Space 1"), { dataTransfer, clientY: 0 });
		expect(order()).toEqual(["Main", "Space 3", "Space 1", "Space 2"]);

		act(() => row("Space 3").focus());
		await user.keyboard("{Alt>}{ArrowDown}{ArrowDown}{/Alt}");
		expect(order()).toEqual(["Main", "Space 1", "Space 2", "Space 3"]);
		expect(document.activeElement).toBe(row("Space 3"));
		expect(store.get(spacesAtom).spaces.map(({ name }) => name)).toEqual(["Space 1", "Space 2", "Space 3"]);
		expect(store.get(spacesAtom).selected).toBe("main");
	});

	it("给对勾留的左边距不依赖样式先后，插件漏进来的 px-2 盖不掉", async () => {
		const user = userEvent.setup();
		const { pill } = renderSwitcher(0);
		await user.click(pill());
		const row = await screen.findByRole("menuitemradio", { name: "Main" });
		expect(row.classList.contains("pl-7")).toBe(true);
		expect(row.classList.contains("px-2")).toBe(false);
	});

	it("从菜单新建工作空间，保存后出现在列表里", async () => {
		const user = userEvent.setup();
		const { store, pill } = renderSwitcher(1);
		await user.click(pill());
		await user.click(await screen.findByRole("menuitem", { name: "New workspace" }));
		const dialog = await screen.findByRole("dialog");
		await user.type(within(dialog).getByLabelText("Workspace name"), "Writing");
		await user.click(within(dialog).getByRole("button", { name: "Save" }));

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(store.get(spacesAtom).spaces.map((space) => space.name)).toEqual(["Space 1", "Writing"]);
	});
});

describe("SpaceSwitcher 工作空间状态", () => {
	const sessionOf = (cwd: string): string => `${cwd}/.vetta/sessions/a.jsonl`;
	/** 让会话能按 cwd 归因到某个空间：会话进 sessionsMap，cwd 登记为该空间的项目。 */
	const placeSession = (store: ReturnType<typeof createStore>, cwd: string, spaceId: string): string => {
		const path = sessionOf(cwd);
		store.set(
			sessionsMapAtom,
			new Map([
				[
					cwd,
					[{ id: "a", path, cwd, firstMessage: "hi", modifiedAt: 1 }],
				],
			]),
		);
		store.set(spacesAtom, (state) => ({ ...state, projects: { ...state.projects, [cwd]: spaceId } }));
		return path;
	};

	it("其他工作空间有会话在跑或在等时，胶囊和菜单里那一行都点灯；等待优先", async () => {
		const user = userEvent.setup();
		const path = sessionOf("/test/space-0");
		const { store, pill } = renderSwitcher(2, { running: [path] });
		placeSession(store, "/test/space-0", "space-0");
		await waitFor(() => expect(pill().getAttribute("aria-label")).toBe("Workspaces · Main · 1 running"));
		expect(pill().querySelector(".project-running-ping")).not.toBeNull();

		act(() => store.set(pendingInteractionPathsAtom, new Map([[path, 1]])));
		expect(pill().getAttribute("aria-label")).toBe("Workspaces · Main · 1 waiting for you");
		expect(pill().querySelector(".project-running-ping")).toBeNull();
		expect(pill().innerHTML).toContain("bg-amber-500");

		await user.click(pill());
		const row = await screen.findByRole("menuitemradio", { name: "Space 1 · 1 waiting for you" });
		expect(row.querySelector("[data-session-waiting]")).not.toBeNull();
		expect(screen.getByRole("menuitemradio", { name: "Space 2" }).querySelector("[data-session-waiting]")).toBeNull();
	});

	it("只有当前工作空间有动静时，胶囊不点灯", async () => {
		const { store, pill } = renderSwitcher(1, { running: [sessionOf("/test/space-0")] });
		placeSession(store, "/test/space-0", "space-0");
		await waitFor(() => expect(pill().querySelector(".project-running-ping")).not.toBeNull());
		act(() => store.set(spacesAtom, (state) => ({ ...state, selected: "space-0" })));
		expect(pill().getAttribute("aria-label")).toBe("Workspaces · Space 1");
		expect(pill().querySelector(".project-running-ping")).toBeNull();
	});
});
