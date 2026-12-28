// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import {
	confirmDialogAtom,
	manageSessionsProjectAtom,
	projectsAtom,
	type SessionInfo,
	sessionsMapAtom,
	sidebarSessionViewAtom,
} from "@shared/store/atoms";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionContextMenuModel } from "./useSessionContextMenuModel";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
const navigate = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));

const PROJECT = "/work/widgets";
const WORKTREE = "/home/.vetta/worktrees/widgets-1/vetta-abc123";
const CONVERSATIONS = "/home/.vetta/conversation";
const store = getDefaultStore();

const session = (path: string, cwd: string): SessionInfo =>
	({ id: path, path, cwd, firstMessage: "hi", modifiedAt: 1 }) as SessionInfo;

beforeEach(() => {
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			config: { get: async () => ({ projects: [], archivedProjects: [] }), onProjectsChanged: () => () => {} },
			im: { onSessionChanged: () => () => {} },
			session: { listRunning: async () => [], listSessions: async () => [], onSessionsChanged: () => () => {} },
		},
	});
	store.set(confirmDialogAtom, null);
	store.set(projectsAtom, [
		{ cwd: PROJECT, name: "Widgets", sessionCount: 2, type: "normal" },
		{ cwd: CONVERSATIONS, name: "Conversations", sessionCount: 1, type: "normal", isDefault: true },
	]);
	store.set(
		sessionsMapAtom,
		new Map([
			[PROJECT, [session("/s/here.jsonl", PROJECT), session("/s/there.jsonl", WORKTREE)]],
			[CONVERSATIONS, [session("/s/chat.jsonl", `${CONVERSATIONS}/0f1e2d3c-0000-4000-8000-000000000000`)]],
		]),
	);
});
afterEach(cleanup);

function menuFor(target: SessionInfo) {
	const { result } = renderHook(() => useSessionContextMenuModel(target, true, false, vi.fn(), vi.fn()));
	return result.current.extraItems?.filter((item) => item.id.startsWith("handoff-")) ?? [];
}

describe("moving a session from the sidebar menu", () => {
	it("offers a new worktree for a session in the project directory, and asks before doing it", async () => {
		const items = menuFor(session("/s/here.jsonl", PROJECT));
		expect(items.map((item) => item.id)).toEqual(["handoff-worktree"]);

		const [item] = items;
		await act(async () => {
			if (item?.kind === "item") item.onSelect();
		});

		await vi.waitFor(() => expect(store.get(confirmDialogAtom)?.title).toBe("worktreeHandoff.toWorktreeTitle"));
	});

	it("offers the way back for a session listed under the project that runs in a worktree", () => {
		expect(menuFor(session("/s/there.jsonl", WORKTREE)).map((item) => item.id)).toEqual(["handoff-project"]);
	});

	it("offers nothing for conversations outside a project", () => {
		expect(menuFor(session("/s/chat.jsonl", `${CONVERSATIONS}/0f1e2d3c-0000-4000-8000-000000000000`))).toEqual([]);
	});
});

describe("managing the project a session belongs to", () => {
	const manageItemFor = (target: SessionInfo) => {
		const { result } = renderHook(() => useSessionContextMenuModel(target, true, false, vi.fn(), vi.fn()));
		return result.current.extraItems?.find((item) => item.id === "manage-project-sessions");
	};

	it("opens the project's session manager, also for a session running in a worktree", () => {
		store.set(manageSessionsProjectAtom, null);
		const item = manageItemFor(session("/s/there.jsonl", WORKTREE));
		act(() => {
			if (item?.kind === "item") item.onSelect();
		});
		expect(store.get(manageSessionsProjectAtom)?.cwd).toBe(PROJECT);
	});

	it("is not offered for conversations outside a project", () => {
		expect(manageItemFor(session("/s/chat.jsonl", CONVERSATIONS))).toBeUndefined();
	});
});

describe("opening the project a session belongs to", () => {
	const detailItemFor = (target: SessionInfo) => {
		const { result } = renderHook(() => useSessionContextMenuModel(target, true, false, vi.fn(), vi.fn()));
		return result.current.extraItems?.find((item) => item.id === "project-detail");
	};
	afterEach(() => store.set(sidebarSessionViewAtom, { grouping: "project" }));

	it("goes to the project page when grouped by status, also for a session running in a worktree", async () => {
		store.set(sidebarSessionViewAtom, { grouping: "status" });
		const item = detailItemFor(session("/s/there.jsonl", WORKTREE));
		await act(async () => {
			if (item?.kind === "item") item.onSelect();
		});
		expect(navigate).toHaveBeenLastCalledWith({ to: "/project/$cwd", params: { cwd: encodeURIComponent(PROJECT) } });
		expect(detailItemFor(session("/s/chat.jsonl", CONVERSATIONS))).toBeUndefined();
	});

	it("is left out when grouped by project, where the project row is right there", () => {
		store.set(sidebarSessionViewAtom, { grouping: "project" });
		expect(detailItemFor(session("/s/here.jsonl", PROJECT))).toBeUndefined();
	});
});
