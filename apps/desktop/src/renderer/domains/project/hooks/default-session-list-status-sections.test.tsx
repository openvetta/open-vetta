// @vitest-environment jsdom
import { automationSessionLinksAtom, pinnedSessionPathsAtom, sidebarSessionViewAtom } from "@shared/store/atoms";
import { attentionSessionPathsAtom } from "@shared/store/attention-sessions-atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import { runningSessionPathsAtom } from "@shared/store/running-sessions-atoms";
import { act, renderHook } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { PropsWithChildren } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SidebarConversationInfo } from "../services/sidebar-conversation-projection";
import { useDefaultSessionListModel } from "./useDefaultSessionListModel";

vi.mock("react-i18next", () => {
	const t = (key: string) => key.replace("sidebar.view.status", "");
	return { useTranslation: () => ({ t, i18n: { language: "zh" } }) };
});

const noop = (): void => {};

/** a 最近回复，之后依次更早。 */
const sessions: SidebarConversationInfo[] = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id, index) => ({
	kind: "conversation",
	id,
	path: id,
	cwd: "/chats",
	firstMessage: id,
	modifiedAt: 100 - index,
}));

afterEach(() => localStorage.removeItem("vetta-sidebar-session-view"));

function setup(activeSessionPath = "") {
	const store = createStore();
	store.set(sidebarSessionViewAtom, { grouping: "status", sort: "updated" });
	const hook = renderHook(
		(props: { activeSessionPath: string }) =>
			useDefaultSessionListModel({
				activeSessionPath: props.activeSessionPath,
				cwd: "/chats",
				filter: "conversation",
				onRenameSession: noop,
				onSelectSession: noop,
				sessions,
			}),
		{
			initialProps: { activeSessionPath },
			wrapper: ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>,
		},
	);
	/** 露出来的内容，标题写成「名称:数量」。 */
	const outline = (): string[] =>
		(hook.result.current.statusSections ?? []).flatMap((section) => [
			`${section.label}:${section.count}`,
			...section.visibleSessions.map((row) => row.label),
		]);
	return { ...hook, store, outline };
}

describe("按状态分组的会话列表", () => {
	it("依次是需要你、进行中、未读、空闲；空段不出现，只有空闲受条数限制", () => {
		const { store, outline } = setup();
		expect(outline()).toEqual(["Idle:8", "a", "b", "c", "d", "e"]);

		act(() => {
			// 等待回答时回合仍在运行，以「需要你」为准。
			store.set(runningSessionPathsAtom, new Set(["g", "h"]));
			store.set(pendingInteractionPathsAtom, new Map([["g", 1]]));
			// 等待回答的会话同时也在主进程的「需要回来看」集合里，不能重复算进未读。
			store.set(attentionSessionPathsAtom, new Set(["g", "f"]));
		});
		expect(outline()).toEqual(["Waiting:1", "g", "Active:1", "h", "Unread:1", "f", "Idle:5", "a", "b", "c", "d", "e"]);
	});

	it("置顶只在所属分段内靠前，不会越过进行中的会话", () => {
		const { store, outline } = setup();
		act(() => {
			store.set(runningSessionPathsAtom, new Set(["c"]));
			store.set(pinnedSessionPathsAtom, new Map([["h", 1]]));
		});
		expect(outline().slice(0, 5)).toEqual(["Active:1", "c", "Idle:7", "h", "a"]);
	});

	it("回答之后会话从需要你回到进行中", () => {
		const { store, outline } = setup();
		act(() => {
			store.set(runningSessionPathsAtom, new Set(["c"]));
			store.set(pendingInteractionPathsAtom, new Map([["c", 1]]));
		});
		expect(outline().slice(0, 2)).toEqual(["Waiting:1", "c"]);
		act(() => store.set(pendingInteractionPathsAtom, new Map()));
		expect(outline().slice(0, 2)).toEqual(["Active:1", "c"]);
	});

	it("打开未读会话、主进程把它移出未读后，立即归入空闲", () => {
		const { store, outline, rerender } = setup();
		act(() => store.set(attentionSessionPathsAtom, new Set(["b", "c"])));
		expect(outline().slice(0, 4)).toEqual(["Unread:2", "b", "c", "Idle:6"]);

		rerender({ activeSessionPath: "c" });
		act(() => store.set(attentionSessionPathsAtom, new Set(["b"])));
		expect(outline().slice(0, 5)).toEqual(["Unread:1", "b", "Idle:7", "a", "c"]);
	});

	it("正在看的会话跑完落进折叠区时自动展开", () => {
		const { store, result } = setup("h");
		act(() => result.current.showAll && result.current.actions.toggleShowAll());
		act(() => store.set(runningSessionPathsAtom, new Set(["h"])));
		expect(result.current.showAll).toBe(false);

		act(() => store.set(runningSessionPathsAtom, new Set()));
		expect(result.current.visibleSessions.map((row) => row.path)).toContain("h");
	});

	it("自动化会话组按一行计数，任一次运行未读则整组进未读，展开的组员不另起标题", () => {
		const { store, result, outline } = setup();
		act(() => {
			store.set(
				automationSessionLinksAtom,
				new Map(["a", "b"].map((path) => [path, { sessionPath: path, taskId: "t", taskName: "Daily", mode: "new-session" }] as const)),
			);
			store.set(attentionSessionPathsAtom, new Set(["b"]));
		});
		act(() => result.current.actions.toggleGroup("t"));
		expect(outline().slice(0, 5)).toEqual(["Unread:1", "Daily", "a", "b", "Idle:6"]);
	});
});
