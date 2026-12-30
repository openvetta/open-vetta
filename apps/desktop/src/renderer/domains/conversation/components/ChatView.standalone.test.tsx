// @vitest-environment jsdom

import {
	activityPanelOpenAtom,
	pageHeaderLeftSlotAtom,
	pageHeaderRightSlotAtom,
	pageHeaderTitleHiddenAtom,
} from "@shared/store/atoms";
import {
	standaloneActivityActiveAtom,
	standaloneActivityByScopeAtom,
	standaloneActivityHostAtom,
	standaloneModeAtom,
} from "@shared/store/standalone-activity-atoms";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider, useAtomValue } from "jotai";
import { type ReactNode, useMemo, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t }) };
});
vi.mock("../hooks/useChatViewModel", () => {
	const result = {
		actions: { finishExport: vi.fn(), openExport: vi.fn(), togglePanel: vi.fn() },
		model: {
			cwd: "/work",
			sessionId: "session-a",
			standaloneScope: "session-a",
			exporting: false,
			exportTitle: "My session",
			header: { exportDisabled: false, exporting: false, exportTitle: "export", panelOpen: false, panelTitle: "panel" },
			workSurface: null,
		},
	};
	return { useChatViewModel: () => result };
});
vi.mock("../hooks/useWindowPinAction", () => {
	const pin = { pinned: false, toggle: vi.fn() };
	return { useWindowPinAction: () => pin };
});
// 有状态的替身：终端一开始没聚焦，底部面板一开始就开着。
vi.mock("@domains/bottom-panel/hooks/useOpenTerminal", () => ({
	useOpenTerminal: () => {
		const [focused, setFocused] = useState(false);
		return useMemo(() => ({ available: true, focused, open: () => setFocused(true) }), [focused]);
	},
}));
vi.mock("@domains/bottom-panel/hooks/useBottomPanelToggle", () => ({
	useBottomPanelToggle: () => {
		const [open, setOpen] = useState(true);
		return useMemo(() => ({ open, toggle: () => setOpen(!open) }), [open]);
	},
}));
vi.mock("@domains/header-actions/ConversationHeaderActions", () => ({
	ConversationHeaderActions: ({
		builtins,
		pinned,
	}: {
		builtins: { key: string; active?: boolean; behavior: { onClick: () => void } }[];
		pinned: ReactNode;
	}) => (
		<div>
			{builtins.map((item) => (
				<button key={item.key} type="button" aria-pressed={item.active ?? false} onClick={item.behavior.onClick}>
					{item.key}
				</button>
			))}
			{pinned}
		</div>
	),
}));
vi.mock("./BackgroundTasksBadge", () => ({ BackgroundTasksBadge: () => null }));
vi.mock("./SandboxGrantsBadge", () => ({ SandboxGrantsBadge: () => null }));
vi.mock("./SessionHeaderCrumb", () => ({ SessionHeaderCrumb: ({ inTab }: { inTab?: boolean }) => <span>{inTab ? "crumb in tab" : "crumb"}</span> }));
vi.mock("./chat-view/ChatHeaderNewSessionButton", () => ({ ChatHeaderNewSessionButton: () => null }));
vi.mock("./chat-view/DefaultChatView", () => ({
	ChatComposer: () => null,
	DefaultChatView: () => null,
}));
vi.mock("../session-conversation/SessionConversation", () => ({ SessionConversation: () => null }));
vi.mock("./input-bar/DefaultInputBarConnector", () => ({ DefaultInputBarConnector: () => null }));

import { ChatView } from "./ChatView";

function Header(): JSX.Element {
	return (
		<header>
			{useAtomValue(pageHeaderLeftSlotAtom)}
			{useAtomValue(pageHeaderRightSlotAtom)}
		</header>
	);
}

function setup() {
	const store = createStore();
	store.set(standaloneActivityHostAtom, {
		scope: "session-a",
		workspaceId: "/work",
		tabs: [{ key: "file", label: "Files" }],
		offBar: [],
	});
	store.set(standaloneActivityByScopeAtom, new Map([["session-a", { enabled: true, keys: ["file" as const], active: "file" as const }]]));
	const noop = vi.fn(async () => undefined);
	render(
		<Provider store={store}>
			<Header />
			<ChatView onSend={noop} onAbort={noop} onSendQueued={noop} />
		</Provider>,
	);
	return { store, user: userEvent.setup() };
}

afterEach(cleanup);

const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");

describe("ChatView header in standalone mode", () => {
	it("moves the project crumb into the chat tab and restores the plain title in the split layout", () => {
		const { store } = setup();
		const tab = screen.getByRole("tab", { name: "standalone.session" });
		expect(tab.title).toBe("My session");
		expect(tab.parentElement?.textContent).toBe("crumb in tabstandalone.session");
		expect(screen.queryByText("crumb")).toBeNull();
		expect(store.get(pageHeaderTitleHiddenAtom)).toBe(true);

		act(() => store.set(standaloneActivityByScopeAtom, new Map()));
		expect(screen.queryByRole("tab")).toBeNull();
		expect(screen.getByText("crumb")).toBeTruthy();
		expect(store.get(pageHeaderTitleHiddenAtom)).toBe(false);
	});

	it("returns to the session before opening the terminal", async () => {
		const { store, user } = setup();
		await user.click(screen.getByRole("button", { name: "builtin:terminal" }));
		expect(store.get(standaloneActivityActiveAtom)).toBeNull();
		expect(pressed("builtin:terminal")).toBe("true");
	});

	it("reveals an already open bottom panel instead of closing it", async () => {
		const { store, user } = setup();
		expect(pressed("builtin:bottom-panel")).toBe("false");
		await user.click(screen.getByRole("button", { name: "builtin:bottom-panel" }));
		expect(store.get(standaloneActivityActiveAtom)).toBeNull();
		expect(pressed("builtin:bottom-panel")).toBe("true");

		await user.click(screen.getByRole("button", { name: "builtin:bottom-panel" }));
		expect(pressed("builtin:bottom-panel")).toBe("false");
	});

	it("replaces the panel button with a menu that returns to the split layout", async () => {
		const { store, user } = setup();
		expect(screen.queryByRole("button", { name: "panel" })).toBeNull();
		await user.click(screen.getByRole("button", { name: "standalone.menu" }));
		expect(store.get(standaloneModeAtom)).toBe(true);
		await user.click(await screen.findByRole("menuitem", { name: "standalone.exit" }));
		expect(store.get(standaloneModeAtom)).toBe(false);
		expect(store.get(activityPanelOpenAtom)).toBe(true);
		expect(screen.getByRole("button", { name: "panel" })).toBeTruthy();
	});

	it("closes every panel tab and stays in standalone mode", async () => {
		const { store, user } = setup();
		await user.click(screen.getByRole("button", { name: "standalone.menu" }));
		await user.click(await screen.findByRole("menuitem", { name: "standalone.closeAll" }));
		expect(screen.getAllByRole("tab")).toHaveLength(1);
		expect(store.get(standaloneModeAtom)).toBe(true);
	});
});
