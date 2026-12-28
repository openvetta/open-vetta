// @vitest-environment jsdom
import { INITIAL_SPACES, spacesAtom } from "@shared/store/spaces";
import { SessionViewMenuButton } from "../../SessionViewMenuButton";
import { SpaceSwitcher } from "../../SpaceSwitcher";
import {
	archivedSessionPathsAtom,
	batchProjectsAtom,
	defaultConversationCwdAtom,
	conversationTagsAtom,
	expandedProjectsAtom,
	defaultImConversationCwdAtom,
	pinnedSessionPathsAtom,
	setSessionArchivedAtom,
	sidebarArchivedOpenAtom,
	sidebarSessionViewAtom,
	projectsAtom,
	projectsInitializedAtom,
	sessionsMapAtom,
	type SessionInfo,
} from "@shared/store/atoms";
import { DEFAULT_SIDEBAR_SECTION_LAYOUT, DEFAULT_STATUS_SECTION_LAYOUT, sidebarSectionLayoutAtom, sidebarStatusSectionLayoutAtom } from "@shared/store/sidebar-sections";
import { attentionSessionPathsAtom } from "@shared/store/attention-sessions-atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import { runningSessionPathsAtom } from "@shared/store/running-sessions-atoms";
import project from "@/shared/i18n/locales/en/project.json";
import { shortcutParts } from "@shared/lib/platform";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { createStore, Provider } from "jotai";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_PROJECT_ICON, PROJECT_TYPE_ICONS, REMOTE_PROJECT_ICON } from "@vetta-org/theme-ui/project";
import { ProjectsPanel } from "./ProjectsPanel";

const STORAGE_KEY = "vetta-sidebar-projects-open";
const VIEW_STORAGE_KEY = "vetta-sidebar-session-view";
const IDLE_OPEN_STORAGE_KEY = "vetta-sidebar-idle-sessions-open";
const DEFAULT_CWD = "/test/conversations";
const i18n = createInstance();
await i18n.init({ lng: "en", fallbackLng: "en", resources: { en: { project } } });
const routedPath = vi.hoisted(() => ({ value: "/settings/spaces" }));
const navigate = vi.hoisted(() => vi.fn((route?: { to: string }) => { if (route) routedPath.value = route.to; }));
const listProjectSession = async (cwd: string): Promise<SessionInfo[]> => [{
	id: "project-session",
	path: `${cwd}/session.jsonl`,
	cwd,
	firstMessage: "Loaded project session",
	modifiedAt: 1,
}];
const listSessions = vi.fn(listProjectSession);
vi.mock("@tanstack/react-router", () => ({
	useLocation: () => routedPath.value,
	useMatches: () => [{ pathname: "/", params: {} }],
	useNavigate: () => navigate,
}));

let availableSidebarWidth: number | undefined;

function renderPanel(withSpaces = false, extraSpaces = false, extraSpaceCount = 0) {
	const store = createStore();
	store.set(projectsAtom, [
		{ cwd: DEFAULT_CWD, type: "normal", isDefault: true, sessionCount: 1 },
		{ cwd: "/test/normal-project", type: "normal", sessionCount: 1 },
		{ cwd: "/test/second-project", type: "normal", sessionCount: 1 },
	]);
	if (withSpaces) store.set(spacesAtom, {
		...INITIAL_SPACES,
		spaces: [
			{ id: "work", name: "Work", icon: { kind: "solar", value: "code" } },
			...(extraSpaces ? [{ id: "personal", name: "Personal", icon: { kind: "emoji" as const, value: "🏠" } }] : []),
			...Array.from({ length: extraSpaceCount }, (_, index) => ({
				id: `extra-${index}`,
				name: `Extra ${index + 1}`,
				icon: { kind: "solar" as const, value: "star" as const },
			})),
		],
		projects: { "/test/normal-project": "work" },
		conversations: { [`${DEFAULT_CWD}/chat.jsonl`]: "work" },
		locations: { work: { kind: "project", cwd: "/test/normal-project" } },
	});
	store.set(projectsInitializedAtom, true);
	store.set(defaultConversationCwdAtom, DEFAULT_CWD);
	store.set(sessionsMapAtom, new Map([[DEFAULT_CWD, [{
		id: "chat",
		path: `${DEFAULT_CWD}/chat.jsonl`,
		cwd: DEFAULT_CWD,
		firstMessage: "Existing conversation",
		modifiedAt: 1,
	}]]]));
	store.set(batchProjectsAtom, [{
		id: "batch-1",
		name: "My batch project",
		prompt: "",
		concurrency: 1,
		createdAt: 1,
		updatedAt: 1,
		tasks: [{
			id: "task-1",
			name: "Task",
			cwd: "/test/task",
			sourcePath: "/test/task/input",
			status: "completed",
			sessionPath: "/test/task/session.jsonl",
			createdAt: 1,
			updatedAt: 1,
		}],
	}]);
	return {
		...render(
			<I18nextProvider i18n={i18n}>
				<Provider store={store}>{withSpaces && <SpaceSwitcher />}<ProjectsPanel onOpenSession={vi.fn()} /><SessionViewMenuButton /></Provider>
			</I18nextProvider>,
		),
		store,
	};
}

beforeEach(() => {
	navigate.mockClear();
	routedPath.value = "/settings/spaces";
	listSessions.mockClear();
	listSessions.mockImplementation(listProjectSession);
	localStorage.removeItem(STORAGE_KEY);
	localStorage.removeItem(VIEW_STORAGE_KEY);
	localStorage.removeItem(IDLE_OPEN_STORAGE_KEY);
	localStorage.removeItem("vetta-sidebar-section-layout");
	localStorage.removeItem("vetta-sidebar-status-section-layout");
	localStorage.removeItem("vetta-sidebar-hidden-projects");
	localStorage.removeItem("vetta-sidebar-conversations-open");
	localStorage.removeItem("vetta-default-conversation-filter");
	localStorage.removeItem("vetta.desktop-spaces.v1");
	availableSidebarWidth = undefined;
	vi.stubGlobal("ResizeObserver", class {
		constructor(private readonly callback: (entries: { contentRect: { width: number } }[]) => void) {}
		observe() {
			if (availableSidebarWidth !== undefined) this.callback([{ contentRect: { width: availableSidebarWidth } }]);
		}
		unobserve() {}
		disconnect() {}
	});
	const subscribe = () => () => {};
	vi.stubGlobal("vetta", {
		batchTasks: { onTaskEvent: subscribe },
		config: {
			onProjectsChanged: subscribe,
			onShortcutsChanged: subscribe,
			get: async () => ({ projects: [{ path: "/test/normal-project" }] }),
		},
		conversationTags: { list: async () => ({ tags: [], assignments: {} }), onChanged: subscribe },
		im: { onSessionChanged: subscribe },
		session: { onSessionsChanged: subscribe, listSessions },
	});
});

afterEach(() => {
	cleanup();
	localStorage.removeItem(STORAGE_KEY);
	localStorage.removeItem(VIEW_STORAGE_KEY);
	localStorage.removeItem(IDLE_OPEN_STORAGE_KEY);
	localStorage.removeItem("vetta-sidebar-section-layout");
	localStorage.removeItem("vetta-sidebar-status-section-layout");
	localStorage.removeItem("vetta-sidebar-hidden-projects");
	localStorage.removeItem("vetta-sidebar-conversations-open");
	localStorage.removeItem("vetta.desktop-spaces.v1");
	vi.unstubAllGlobals();
});

describe("ProjectsPanel project disclosure", () => {
	it("reflects the first project expansion before reading history and navigates when clicking the label", async () => {
		renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		const nextFrames: FrameRequestCallback[] = [];
		vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => nextFrames.push(callback));
		const advanceFrame = () => {
			for (const callback of nextFrames.splice(0)) callback(performance.now());
		};
		const toggle = (expanded: boolean) => screen.getByRole("button", { name: "normal-project", expanded });

		fireEvent.click(toggle(false));
		expect(toggle(true).getAttribute("aria-busy")).toBe("true");
		expect(listSessions).not.toHaveBeenCalled();
		expect(navigate).not.toHaveBeenCalled();
		await act(async () => {
			advanceFrame();
			advanceFrame();
		});
		expect(await screen.findByRole("button", { name: "Loaded project session" })).toBeDefined();

		expect(toggle(true).getAttribute("aria-busy")).toBe("false");
		fireEvent.click(toggle(true));
		expect(screen.queryByRole("button", { name: "Loaded project session" })).toBeNull();
		fireEvent.click(screen.getByText("second-project", { selector: "button" }));
		expect(screen.getByRole("button", { name: "second-project", expanded: true })).toBeDefined();
		expect(navigate).toHaveBeenCalledWith({ to: "/project/$cwd", params: { cwd: "%2Ftest%2Fsecond-project" } });
		expect(listSessions).not.toHaveBeenCalledWith("/test/second-project");
		await act(async () => {
			advanceFrame();
			advanceFrame();
		});
		expect(listSessions).toHaveBeenCalledWith("/test/second-project");
		expect(await screen.findByRole("button", { name: "Loaded project session" })).toBeDefined();
	});
	it("defaults to expanded when the stored value is not a boolean", async () => {
		localStorage.setItem(STORAGE_KEY, JSON.stringify("false"));
		renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		expect(screen.getByRole("button", { name: "Projects" }).getAttribute("aria-expanded")).toBe("true");
	});

	it("collapses the chats from their title, showing how many are inside, and remembers it", async () => {
		renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		fireEvent.click(screen.getByRole("button", { name: "Chat", expanded: true }));
		expect(screen.queryByRole("button", { name: "Existing conversation" })).toBeNull();
		expect(screen.getByRole("button", { name: /^Chat/, expanded: false }).textContent).toBe("Chat1");
		expect(localStorage.getItem("vetta-sidebar-conversations-open")).toBe("false");

		// 两个普通项目加一个批量项目。
		fireEvent.click(screen.getByRole("button", { name: "Projects", expanded: true }));
		expect(screen.getByRole("button", { name: /^Projects/, expanded: false }).textContent).toBe("Projects3");
	});

	it("shows both project types by default, keeps conversations accessible, and restores both saved states", async () => {
		const first = renderPanel();
		const trigger = () => screen.getByRole("button", { name: /^Projects/ });
		const normal = () => screen.queryByRole("button", { name: "normal-project", expanded: false });
		const batch = () => screen.queryByRole("button", { name: "My batch project", expanded: false });
		const arrow = () => trigger().querySelector('[aria-hidden="true"]');
		await screen.findByRole("button", { name: "Existing conversation" });
		expect(arrow()?.classList.contains("icon-[solar--alt-arrow-down-linear]")).toBe(true);
		expect(trigger().getAttribute("aria-expanded")).toBe("true");
		expect(normal()).not.toBeNull();
		expect(batch()).not.toBeNull();

		const contentId = trigger().getAttribute("aria-controls");
		const content = document.getElementById(contentId ?? "");
		expect(content?.parentElement?.classList.contains("grid-cols-1")).toBe(true);
		normal()?.focus();
		fireEvent.click(trigger());
		expect(document.activeElement).toBe(trigger());
		expect(trigger().getAttribute("aria-expanded")).toBe("false");
		expect(arrow()?.classList.contains("icon-[solar--alt-arrow-right-linear]")).toBe(true);
		expect(content?.hasAttribute("inert")).toBe(true);
		expect(content?.parentElement?.classList.contains("grid-cols-1")).toBe(true);
		expect(normal()).toBeNull();
		expect(batch()).toBeNull();
		const conversation = screen.getByRole("button", { name: "Existing conversation" });
		conversation.focus();
		expect(document.activeElement).toBe(conversation);

		first.unmount();
		const second = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		expect(trigger().getAttribute("aria-expanded")).toBe("false");
		expect(normal()).toBeNull();
		fireEvent.click(trigger());
		expect(normal()).not.toBeNull();
		expect(batch()).not.toBeNull();
		second.unmount();

		renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		expect(trigger().getAttribute("aria-expanded")).toBe("true");
		expect(normal()).not.toBeNull();
	});
});


it("switches project and chat membership together, preserving the global page", async () => {
	renderPanel(true);
	await screen.findByRole("button", { name: "My batch project", expanded: false });
	expect(screen.queryByRole("button", { name: "normal-project", expanded: false })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Work" }));
	await screen.findByRole("button", { name: "Existing conversation" });
	expect(screen.getByRole("button", { name: "normal-project", expanded: false })).toBeDefined();
	expect(screen.queryByRole("button", { name: "My batch project", expanded: false })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Main workspace" }));
	await screen.findByRole("button", { name: "My batch project", expanded: false });
	expect(screen.queryByRole("button", { name: "Existing conversation" })).toBeNull();
	expect(routedPath.value).toBe("/settings/spaces");
});

// 标题行按钮：列表为空时常驻引导创建，有内容后只在悬停标题行（或键盘聚焦）时出现。
it("keeps section header actions visible only while their list is empty", async () => {
	renderPanel(true, true);
	// 空列表里另有同名的引导按钮，只看标题行上带显示方式的那个。
	const reveal = (name: string) =>
		screen.getAllByRole("button", { name }).find((button) => button.dataset.reveal)?.dataset.reveal;

	// 主空间：有项目，但没有归属这里的对话。
	await screen.findByRole("button", { name: "My batch project", expanded: false });
	expect(reveal("Add Project")).toBe("hover");
	expect(reveal("New Session")).toBe("always");

	// Work：项目和对话都有。
	fireEvent.click(screen.getByRole("button", { name: "Work" }));
	await screen.findByRole("button", { name: "Existing conversation" });
	expect(reveal("Add Project")).toBe("hover");
	expect(reveal("New Session")).toBe("hover");

	// Personal：项目和对话都没有。
	fireEvent.click(screen.getByRole("button", { name: "Personal" }));
	await waitFor(() => expect(screen.queryByRole("button", { name: "Existing conversation" })).toBeNull());
	expect(reveal("Add Project")).toBe("always");
});

describe("ProjectsPanel add project entry (openvetta/open-vetta#94)", () => {
	const addProjectTrigger = () =>
		screen.queryAllByRole("button", { name: "Add Project" }).find((button) => button.dataset.reveal);

	it("keeps the add project button reachable with chats but no projects", async () => {
		const { store } = renderPanel();
		act(() => {
			store.set(projectsAtom, [{ cwd: DEFAULT_CWD, type: "normal", isDefault: true, sessionCount: 1 }]);
			store.set(batchProjectsAtom, []);
		});
		await screen.findByRole("button", { name: "Existing conversation" });

		await waitFor(() => expect(addProjectTrigger()?.dataset.reveal).toBe("always"));
		fireEvent.click(addProjectTrigger() as HTMLElement);
		expect(await screen.findByText("Add from remote host")).toBeDefined();
	});

});

it("opens an overflow workspace and highlights the grouped trigger in a narrow sidebar", async () => {
	availableSidebarWidth = 68;
	renderPanel(true, true);
	const more = screen.getByRole("button", { name: "More workspaces" });
	expect(screen.queryByRole("button", { name: "Work" })).toBeNull();
	fireEvent.click(more);
	expect(more.getAttribute("aria-expanded")).toBe("true");
	fireEvent.click(await screen.findByRole("button", { name: "Work" }));
	await screen.findByRole("button", { name: "Existing conversation" });
	expect(more.getAttribute("aria-expanded")).toBe("false");
	expect(more.getAttribute("aria-pressed")).toBe("true");
});

it("lists every workspace in the switcher menu with its shortcut and ends with the workspace settings entry", async () => {
	availableSidebarWidth = 68;
	renderPanel(true, false, 9);
	fireEvent.click(screen.getByRole("button", { name: "More workspaces" }));
	const dialog = await screen.findByRole("dialog");
	const rows: Array<[string, number]> = [
		["Main workspace", 1],
		["Work", 2],
		...Array.from({ length: 9 }, (_, index): [string, number] => [`Extra ${index + 1}`, index + 3]),
	];
	for (const [name, position] of rows) {
		const row = within(dialog).getByRole("button", { name });
		const hints = [...row.querySelectorAll("kbd")].map((hint) => hint.textContent);
		if (position <= 9) {
			expect(hints).toEqual(shortcutParts(`ctrl+${position}`));
		} else {
			expect(hints).toEqual([]);
		}
	}

	fireEvent.click(within(dialog).getByRole("button", { name: "Workspace settings" }));
	expect(navigate).toHaveBeenLastCalledWith({ to: "/settings/$tab", params: { tab: "spaces" } });
});

it("restores the last project in the destination workspace and opens a new chat when it has no saved page", async () => {
	routedPath.value = "/new-session/default";
	renderPanel(true);
	fireEvent.click(screen.getByRole("button", { name: "Work" }));
	await waitFor(() => expect(routedPath.value).toBe("/project/$cwd"));
	fireEvent.click(screen.getByRole("button", { name: "Main workspace" }));
	await waitFor(() => expect(routedPath.value).toBe("/new-session/$cwd"));
});

// 回归：agent 提问期间 running 仍为 true，只有 waiting 翻转。列表行曾经因为视图对象
// 被按 path 复用（比较时漏了 waiting）而继续显示旋转图标，必须切换会话才会刷新。
it("flips a session row between running and waiting without reselecting it", async () => {
	const { store } = renderPanel();
	const sessionPath = `${DEFAULT_CWD}/chat.jsonl`;
	const leading = () =>
		screen.getByRole("button", { name: "Existing conversation" }).querySelector(
			"[data-session-leading-icon]",
		);
	await screen.findByRole("button", { name: "Existing conversation" });
	expect(leading()).toBeNull();

	act(() => store.set(runningSessionPathsAtom, new Set([sessionPath])));
	await waitFor(() => expect(leading()?.classList.contains("project-running-icon")).toBe(true));

	act(() => store.set(pendingInteractionPathsAtom, new Map([[sessionPath, 1]])));
	await waitFor(() => expect(leading()?.getAttribute("data-session-waiting")).toBe("true"));

	act(() => store.set(pendingInteractionPathsAtom, new Map()));
	await waitFor(() => expect(leading()?.getAttribute("data-session-waiting")).toBeNull());
	expect(leading()?.classList.contains("project-running-icon")).toBe(true);
});

describe("ProjectsPanel session view settings", () => {
	function chooseViewOption(group: string, option: string): void {
		fireEvent.keyDown(screen.getByRole("button", { name: "View options" }), { key: "Enter" });
		fireEvent.click(screen.getByRole("menuitem", { name: group }));
		fireEvent.click(screen.getByRole("menuitem", { name: option }));
	}

	function rowTitles(): string[] {
		return screen.getAllByRole("button", { name: /^(Alpha|Beta)$/ }).map((row) => row.textContent ?? "");
	}

	it("flattens every project's chats into one status-grouped list and switches back from the same menu", async () => {
		renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		expect(screen.getByRole("button", { name: "Projects" })).toBeDefined();

		chooseViewOption("Group by", "Status");

		expect(screen.queryByRole("button", { name: "Projects" })).toBeNull();
		expect(screen.queryByRole("button", { name: "My batch project", expanded: false })).toBeNull();
		// 两个项目平时未展开、会话未读取；平铺后各自补读，行内标注所属项目。
		const projectRows = await screen.findAllByRole("button", { name: /Loaded project session/ });
		expect(projectRows.map((row) => row.textContent)).toEqual(
			expect.arrayContaining(["Loaded project sessionnormal-project", "Loaded project sessionsecond-project"]),
		);
		expect(screen.getByRole("button", { name: "Existing conversation" }).textContent).toBe("Existing conversationNo project");

		// 第一段标题行的更多菜单不重复提供分组与排序；它的「更多」在 DOM 上先于各会话行的「更多」。
		const [sectionMore] = screen.getAllByRole("button", { name: "More" });
		fireEvent.click(sectionMore as HTMLElement);
		const sectionMenu = await screen.findByRole("menu");
		expect(within(sectionMenu).queryByRole("menuitem", { name: "Group by" })).toBeNull();
		fireEvent.keyDown(sectionMenu, { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

		// 项目区收起后，漏斗仍在，可以切回按项目分组。
		chooseViewOption("Group by", "Project");
		expect(await screen.findByRole("button", { name: "Projects" })).toBeDefined();
		expect(screen.queryByRole("button", { name: /Loaded project session/ })).toBeNull();
	});

	it("keeps In progress and Unread always open and only lets Idle collapse, remembering the choice", async () => {
		const { store } = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		act(() => store.set(sidebarSessionViewAtom, { grouping: "status" }));
		// 等项目会话补读完：读取按 cwd 在模块级去重，留着没完成的会串到下一个用例。
		expect(await screen.findAllByRole("button", { name: /Loaded project session/ })).toHaveLength(2);
		act(() => {
			store.set(sessionsMapAtom, (prev) => new Map([...prev, [DEFAULT_CWD, [
				{ id: "a", path: `${DEFAULT_CWD}/a.jsonl`, cwd: DEFAULT_CWD, firstMessage: "Alpha", modifiedAt: 10 },
				{ id: "b", path: `${DEFAULT_CWD}/b.jsonl`, cwd: DEFAULT_CWD, firstMessage: "Beta", modifiedAt: 5 },
				{ id: "c", path: `${DEFAULT_CWD}/c.jsonl`, cwd: DEFAULT_CWD, firstMessage: "Gamma", modifiedAt: 1 },
			]]]));
			store.set(runningSessionPathsAtom, new Set([`${DEFAULT_CWD}/b.jsonl`]));
			store.set(attentionSessionPathsAtom, new Set([`${DEFAULT_CWD}/c.jsonl`]));
		});

		expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
			"In progress1",
			"Unread1",
		]);
		// 右上角的状态：运行中转圈、未读圆点，空闲不画。
		const status = (name: string) =>
			screen.getByRole("button", { name }).querySelector("[data-session-status]")?.getAttribute("data-session-status");
		expect(["Beta", "Gamma", "Alpha"].map(status)).toEqual(["running", "unread", undefined]);
		expect(screen.queryByRole("button", { name: /^In progress/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Unread/ })).toBeNull();

		expect(screen.getByRole("button", { name: "Alpha" })).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: /^Idle/, expanded: true }));
		expect(screen.getByRole("button", { name: /^Idle/, expanded: false })).toBeDefined();
		expect(screen.queryByRole("button", { name: "Alpha" })).toBeNull();
		expect(screen.getByRole("button", { name: "Beta" })).toBeDefined();
		expect(screen.getByRole("button", { name: "Gamma" })).toBeDefined();
		expect(localStorage.getItem(IDLE_OPEN_STORAGE_KEY)).toBe("false");
	});

	it("returns the Idle list to its default length after collapsing and reopening the section", async () => {
		const { store } = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		act(() => store.set(sidebarSessionViewAtom, { grouping: "status" }));
		// 同上：等补读完成，避免未完成的读取串到下一个用例。
		expect(await screen.findAllByRole("button", { name: /Loaded project session/ })).toHaveLength(2);
		act(() => {
			store.set(sessionsMapAtom, (prev) => new Map([...prev, [DEFAULT_CWD, Array.from({ length: 8 }, (_, index) => ({
				id: `chat-${index}`,
				path: `${DEFAULT_CWD}/chat-${index}.jsonl`,
				cwd: DEFAULT_CWD,
				firstMessage: `Chat ${index}`,
				modifiedAt: 100 - index,
			}))]]));
		});
		const more = () => screen.queryByRole("button", { name: "Show more (5)" });
		const idle = () => screen.getByRole("button", { name: /^Idle/ });
		expect(more()).not.toBeNull();
		fireEvent.click(more() as HTMLElement);
		expect(more()).toBeNull();

		fireEvent.click(idle());
		fireEvent.click(idle());

		expect(idle().getAttribute("aria-expanded")).toBe("true");
		expect(more()).not.toBeNull();
		expect(screen.getAllByRole("button", { name: /^Chat \d$/ })).toHaveLength(5);
	});

	it("drops the Chat title and its create buttons when grouped by status, keeping More", async () => {
		const { store } = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		act(() => store.set(sidebarSessionViewAtom, { grouping: "status" }));
		expect(await screen.findAllByRole("button", { name: /Loaded project session/ })).toHaveLength(2);
		for (const name of ["Chat", "New Session", "Add Project"]) {
			expect(screen.queryByRole("button", { name })).toBeNull();
		}
		fireEvent.click(screen.getAllByRole("button", { name: "More" })[0] as HTMLElement);
		expect(await screen.findByRole("menuitem", { name: "Manage sessions" })).toBeDefined();
	});

	it("filters projects and chats by one tag, whichever way they are grouped", async () => {
		const { store } = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		fireEvent.keyDown(screen.getByRole("button", { name: "View options" }), { key: "Enter" });
		fireEvent.click(screen.getByRole("menuitem", { name: "Tag" }));
		// 还没有标签时只有「管理标签」，可以从这里建第一个。
		expect(screen.queryByRole("menuitem", { name: "All" })).toBeNull();
		fireEvent.click(screen.getByRole("menuitem", { name: "Manage tags…" }));
		const manager = await screen.findByRole("dialog", { name: "Manage tags" });
		fireEvent.keyDown(document.body, { key: "Escape" });
		await waitFor(() => expect(manager.isConnected).toBe(false));
		act(() => store.set(conversationTagsAtom, {
			tags: [
				{ id: "t1", name: "Urgent", color: "#ff5f57", createdAt: 1 },
				{ id: "t2", name: "Unused", color: "#0a84ff", createdAt: 2 },
			],
			assignments: { "/test/normal-project/session.jsonl": ["t1"] },
		}));

		// 项目没展开过也会补读；有匹配的项目自动展开，其余项目和没有匹配的「对话」收起。
		chooseViewOption("Tag", "Urgent");
		expect(await screen.findByRole("button", { name: /Loaded project session/ })).toBeDefined();
		await waitFor(() => expect(store.get(sessionsMapAtom).has("/test/second-project")).toBe(true));
		expect(screen.queryByText("second-project")).toBeNull();
		expect(screen.queryByText("My batch project")).toBeNull();
		expect(screen.queryByRole("button", { name: "Existing conversation" })).toBeNull();

		act(() => store.set(sidebarSessionViewAtom, { grouping: "status" }));
		expect(screen.getAllByRole("button", { name: /Loaded project session/ })).toHaveLength(1);
		act(() => store.set(sidebarSessionViewAtom, { grouping: "project" }));

		chooseViewOption("Tag", "Unused");
		expect(screen.getByText("No conversations with this tag")).toBeDefined();

		fireEvent.click(screen.getByRole("button", { name: "Clear tag filter: Unused" }));
		expect(screen.getByRole("button", { name: "Existing conversation" })).toBeDefined();
		// 筛选时的自动展开不留下痕迹。
		expect(screen.queryByRole("button", { name: /Loaded project session/ })).toBeNull();
	});

	it("tells remote projects, local projects and plain chats apart by icon when grouped by status", async () => {
		const { store } = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		const remoteCwd = "ssh://host-1/srv/app";
		act(() => {
			store.set(projectsAtom, [
				{ cwd: DEFAULT_CWD, type: "normal", isDefault: true, sessionCount: 1 },
				{ cwd: "/test/normal-project", type: "normal", sessionCount: 1 },
				{ cwd: remoteCwd, name: "Remote app", type: "normal", sessionCount: 1 },
			]);
			store.set(sidebarSessionViewAtom, { grouping: "status" });
		});
		expect(await screen.findAllByRole("button", { name: /Loaded project session/ })).toHaveLength(2);
		const usesIcon = (name: RegExp, icon: string) =>
			screen.getByRole("button", { name }).querySelector(`[class*="${icon}]"]`) !== null;
		expect(usesIcon(/Remote app$/, REMOTE_PROJECT_ICON.slice(6, -1))).toBe(true);
		expect(usesIcon(/normal-project$/, PROJECT_TYPE_ICONS.normal.slice(6, -1))).toBe(true);
		expect(usesIcon(/^Existing conversation$/, NO_PROJECT_ICON.slice(6, -1))).toBe(true);
	});

	it("offers tags on a project session", async () => {
		const { store } = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		act(() => store.set(sidebarSessionViewAtom, { grouping: "status" }));
		expect(await screen.findAllByRole("button", { name: /Loaded project session/ })).toHaveLength(2);
		act(() => {
			store.set(expandedProjectsAtom, new Set(["/test/normal-project"]));
			store.set(sidebarSessionViewAtom, { grouping: "project" });
		});
		fireEvent.contextMenu(await screen.findByRole("button", { name: /Loaded project session/ }));
		expect(await screen.findByRole("menuitem", { name: "Tags" })).toBeDefined();
	});

	it("returns keyboard focus to the view options button when its menu is dismissed", async () => {
		renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		const trigger = screen.getByRole("button", { name: "View options" });

		fireEvent.keyDown(trigger, { key: "Enter" });
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		fireEvent.keyDown(screen.getByRole("menuitem", { name: "Group by" }), { key: "Escape" });

		await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Group by" })).toBeNull());
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(trigger);
	});

	it("opens a project chat from the status-grouped list using that project's session access", async () => {
		// 只读会话：按所属项目的 cwd 才能查到 access 并进入只读视图；查错 cwd 会退化成交互式恢复。
		listSessions.mockImplementation(async (cwd: string) =>
			(await listProjectSession(cwd)).map((session) => ({
				...session,
				access: { readHistory: true, resume: false, rename: false, delete: false },
			})),
		);
		const { store } = renderPanel();
		act(() => store.set(sidebarSessionViewAtom, { grouping: "status" }));
		const rows = await screen.findAllByRole("button", { name: /Loaded project session/ });
		const row = rows.find((candidate) => candidate.textContent?.endsWith("normal-project"));

		fireEvent.click(row as HTMLElement);

		await waitFor(() => expect(routedPath.value).toBe("/viewer/$path"));
	});

	it("sorts by last reply with active chats first, or by creation time", async () => {
		const { store } = renderPanel();
		act(() =>
			store.set(sessionsMapAtom, new Map([[DEFAULT_CWD, [
				{ id: "a", path: `${DEFAULT_CWD}/a.jsonl`, cwd: DEFAULT_CWD, firstMessage: "Alpha", modifiedAt: 10, createdAt: 1 },
				{ id: "b", path: `${DEFAULT_CWD}/b.jsonl`, cwd: DEFAULT_CWD, firstMessage: "Beta", modifiedAt: 5, createdAt: 2 },
			]]])),
		);
		await screen.findByRole("button", { name: "Alpha" });
		expect(rowTitles()).toEqual(["Alpha", "Beta"]);

		act(() => store.set(runningSessionPathsAtom, new Set([`${DEFAULT_CWD}/b.jsonl`])));
		await waitFor(() => expect(rowTitles()).toEqual(["Beta", "Alpha"]));

		chooseViewOption("Sort by", "Created");
		act(() => store.set(runningSessionPathsAtom, new Set([`${DEFAULT_CWD}/a.jsonl`])));
		await waitFor(() => expect(rowTitles()).toEqual(["Beta", "Alpha"]));
		expect(JSON.parse(localStorage.getItem(VIEW_STORAGE_KEY) as string)).toMatchObject({ sort: "created" });
	});
});


describe("ProjectsPanel section visibility and order", () => {
	const IM_CWD = "/test/im";
	const clawSession: SessionInfo = {
		id: "claw",
		path: `${IM_CWD}/claw.jsonl`,
		cwd: IM_CWD,
		firstMessage: "From WeChat",
		modifiedAt: 1,
		access: { readHistory: true, resume: false, rename: true, delete: true },
	};

	function openSectionsMenu(): void {
		fireEvent.keyDown(screen.getByRole("button", { name: "View options" }), { key: "Enter" });
		fireEvent.click(screen.getByRole("menuitem", { name: "Show" }));
	}
	const option = (name: string) => screen.getByRole("menuitemcheckbox", { name });
	/** 按 DOM 顺序列出各分段标题。 */
	const sectionTitles = (container: HTMLElement) =>
		[...container.querySelectorAll('[data-sidebar-selection-scroll] [role="heading"], [data-sidebar-selection-scroll] button[aria-controls]')]
			.map((node) => node.textContent);

	it("keeps Claw hidden until the user turns it on, then opens its chats read-only from their own folder", async () => {
		listSessions.mockImplementation(async (cwd: string) => (cwd === IM_CWD ? [clawSession] : listProjectSession(cwd)));
		const { store, container } = renderPanel();
		act(() => store.set(defaultImConversationCwdAtom, IM_CWD));
		await screen.findByRole("button", { name: "Existing conversation" });
		expect(sectionTitles(container)).toEqual(["Projects", "Chat"]);

		openSectionsMenu();
		expect(option("Claw chats").getAttribute("aria-checked")).toBe("false");
		fireEvent.click(option("Claw chats"));
		// 勾选后菜单不关，可以接着调整。
		expect(option("Claw chats").getAttribute("aria-checked")).toBe("true");
		expect(sectionTitles(container)).toEqual(["Projects", "Chat", "Claw"]);

		fireEvent.click(await screen.findByText("From WeChat"));
		await waitFor(() => expect(routedPath.value).toBe("/viewer/$path"));
	});

	it("hides a section and reorders with Alt+Arrow, keeping focus on the moved item", async () => {
		const { container } = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		openSectionsMenu();

		option("Projects").focus();
		fireEvent.keyDown(option("Projects"), { key: "ArrowDown", altKey: true });
		expect(sectionTitles(container)).toEqual(["Chat", "Projects"]);
		expect(document.activeElement).toBe(option("Projects"));

		fireEvent.click(option("Chats"));
		expect(sectionTitles(container)).toEqual(["Projects"]);
		expect(screen.queryByText("Existing conversation")).toBeNull();
	});

	it("reorders by dragging an item onto another one", async () => {
		const { container } = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		openSectionsMenu();

		const dataTransfer = { setData: vi.fn(), getData: () => "", effectAllowed: "", dropEffect: "" };
		fireEvent.dragStart(option("Chats"), { dataTransfer });
		fireEvent.dragOver(option("Projects"), { dataTransfer, clientY: 0 });
		fireEvent.drop(option("Projects"), { dataTransfer, clientY: 0 });
		expect(sectionTitles(container)).toEqual(["Chat", "Projects"]);
	});

	it("filters which projects and chats are listed, in both groupings, and remembers it", async () => {
		const { store } = renderPanel();
		await screen.findByRole("button", { name: "Existing conversation" });
		const openFilter = (): void => {
			fireEvent.keyDown(screen.getByRole("button", { name: "View options" }), { key: "Enter" });
			fireEvent.click(screen.getByRole("menuitem", { name: "Filter by" }));
		};

		// 按项目分组：取消勾选的项目不再列出；菜单不关，可以接着勾。
		openFilter();
		expect(screen.getByRole("menuitem", { name: "Show all" }).getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(option("second-project"));
		fireEvent.click(option("My batch project"));
		expect(option("second-project").getAttribute("aria-checked")).toBe("false");
		expect(screen.queryByText("second-project", { selector: "button" })).toBeNull();
		expect(screen.queryByText("My batch project", { selector: "button" })).toBeNull();
		expect(screen.getByText("normal-project", { selector: "button" })).toBeDefined();
		expect(JSON.parse(localStorage.getItem("vetta-sidebar-hidden-projects") ?? "[]")).toEqual([
			"/test/second-project",
			"batch-1",
		]);

		// 按状态分组沿用同一份选择；再取消「对话」，列表里只剩勾选的项目。
		act(() => store.set(sidebarSessionViewAtom, { grouping: "status" }));
		expect((await screen.findByText("Loaded project session")).closest("button")?.textContent).toContain("normal-project");
		expect(screen.queryByRole("menuitemcheckbox", { name: "My batch project" })).toBeNull();
		fireEvent.click(option("Chats"));
		expect(screen.queryByText("Existing conversation")).toBeNull();

		fireEvent.click(screen.getByRole("menuitem", { name: "Show all" }));
		expect(screen.getByRole("button", { name: "Existing conversation" })).toBeDefined();
		await waitFor(() => expect(screen.getAllByRole("button", { name: /Loaded project session/ })).toHaveLength(2));
	});

	it("keeps Claw and Archived below the status list, both off until turned on", async () => {
		listSessions.mockImplementation(async (cwd: string) => (cwd === IM_CWD ? [clawSession] : listProjectSession(cwd)));
		const { store, container } = renderPanel();
		act(() => {
			store.set(defaultImConversationCwdAtom, IM_CWD);
			store.set(archivedSessionPathsAtom, new Map([["/test/normal-project/session.jsonl", 1]]));
			// 按项目分组时的展示设置不影响这里。
			store.set(sidebarSectionLayoutAtom, { ...DEFAULT_SIDEBAR_SECTION_LAYOUT, hidden: ["projects"] });
			store.set(sidebarSessionViewAtom, { grouping: "status" });
		});
		expect(await screen.findAllByRole("button", { name: /Loaded project session/ })).toHaveLength(1);
		const blocks = () => sectionTitles(container).filter((title) => /Claw|Archived/.test(title ?? ""));
		expect(blocks()).toEqual([]);

		openSectionsMenu();
		expect(screen.getAllByRole("menuitemcheckbox").map((item) => item.textContent)).toEqual(["Claw chats", "Archived"]);
		fireEvent.click(option("Claw chats"));
		fireEvent.click(option("Archived"));
		expect(blocks()).toEqual([expect.stringContaining("Claw"), expect.stringContaining("Archived")]);
		expect(sectionTitles(container)[0]).toContain("Idle");
	});
});

describe("ProjectsPanel archived sessions", () => {
	it("hides Archived section when empty, moves archived sessions there, unpins on archive, opens history on click, and restores without re-pinning", async () => {
		const opened: Array<[string, string | undefined]> = [];
		const onOpenSession = async (cwd: string, sessionPath?: string) => {
			opened.push([cwd, sessionPath]);
		};
		const archiveSet = vi.fn(async ({ path, archived }: { path: string; archived: boolean }) => ({
			archives: archived ? [{ path, archivedAt: 100 }] : [],
		}));
		const subscribe = () => () => {};
		vi.stubGlobal("vetta", {
			batchTasks: { onTaskEvent: subscribe },
			config: {
				onProjectsChanged: subscribe,
				onShortcutsChanged: subscribe,
				get: async () => ({ projects: [{ path: "/test/normal-project" }] }),
			},
			conversationTags: { list: async () => ({ tags: [], assignments: {} }), onChanged: subscribe },
			im: { onSessionChanged: subscribe },
			session: { onSessionsChanged: subscribe, listSessions },
			sessionArchives: { list: async () => ({ archives: [] }), set: archiveSet, forget: vi.fn(), onChanged: subscribe },
		});

		const store = createStore();
		const chatPath = `${DEFAULT_CWD}/chat.jsonl`;
		const projectPath = "/test/normal-project/session.jsonl";
		store.set(projectsAtom, [
			{ cwd: DEFAULT_CWD, type: "normal", isDefault: true, sessionCount: 1 },
			{ cwd: "/test/normal-project", type: "normal", sessionCount: 1 },
		]);
		store.set(projectsInitializedAtom, true);
		store.set(defaultConversationCwdAtom, DEFAULT_CWD);
		store.set(
			sessionsMapAtom,
			new Map([
				[DEFAULT_CWD, [{ id: "chat", path: chatPath, cwd: DEFAULT_CWD, firstMessage: "Existing conversation", modifiedAt: 2 }]],
				[
					"/test/normal-project",
					[{ id: "proj-1", path: projectPath, cwd: "/test/normal-project", firstMessage: "Project thread", modifiedAt: 1 }],
				],
			]),
		);
		store.set(pinnedSessionPathsAtom, new Map([[chatPath, 50]]));
		store.set(sidebarArchivedOpenAtom, false);

		render(
			<I18nextProvider i18n={i18n}>
				<Provider store={store}>
					<ProjectsPanel onOpenSession={onOpenSession} />
				</Provider>
			</I18nextProvider>,
		);

		expect(screen.getByRole("button", { name: "Existing conversation" })).toBeDefined();
		expect(screen.queryByRole("button", { name: /^Archived/ })).toBeNull();

		// Archive the pinned default conversation: disappears from default list, unpinned, Archived section appears.
		act(() => store.set(setSessionArchivedAtom, { path: chatPath, archived: true }));
		expect(store.get(pinnedSessionPathsAtom).has(chatPath)).toBe(false);
		expect(screen.queryByRole("button", { name: "Existing conversation" })).toBeNull();

		const archivedTrigger = await screen.findByRole("button", { name: /^Archived/ });
		fireEvent.click(archivedTrigger);

		const archivedRow = await screen.findByRole("button", { name: "Existing conversation" });
		fireEvent.click(archivedRow);
		await waitFor(() => expect(opened).toEqual([[DEFAULT_CWD, chatPath]]));

		// Flat view also keeps archived sessions out of the main list.
		act(() => {
			store.set(sidebarStatusSectionLayoutAtom, { ...DEFAULT_STATUS_SECTION_LAYOUT, hidden: ["claw"] });
			store.set(sidebarSessionViewAtom, { grouping: "status" });
		});
		expect(screen.getByRole("button", { name: /Project thread/ })).toBeDefined();
		expect(screen.getAllByRole("button", { name: "Existing conversation" })).toHaveLength(1);

		// Unarchive: returns to main list, stays unpinned, and empty Archived section disappears.
		act(() => store.set(setSessionArchivedAtom, { path: chatPath, archived: false }));
		expect(store.get(archivedSessionPathsAtom).size).toBe(0);
		expect(store.get(pinnedSessionPathsAtom).has(chatPath)).toBe(false);
		await waitFor(() => expect(screen.queryByRole("button", { name: /^Archived/ })).toBeNull());
		expect(screen.getByRole("button", { name: "Existing conversation" })).toBeDefined();
	});
});
