// @vitest-environment jsdom
import { attentionSessionPathsAtom } from "@shared/store/attention-sessions-atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import { runningSessionPathsAtom } from "@shared/store/running-sessions-atoms";
import common from "@/shared/i18n/locales/en/common.json";
import { act, cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { createStore, Provider } from "jotai";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarCommandMenuTrigger } from "./SidebarCommandMenuTrigger";

const i18n = createInstance();
await i18n.init({ lng: "en", fallbackLng: "en", resources: { en: { common } } });

beforeEach(() => {
	vi.stubGlobal("vetta", {
		config: {
			get: async () => ({ shortcuts: { bindings: {} } }),
			onShortcutsChanged: () => () => {},
		},
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function renderTrigger() {
	const store = createStore();
	render(
		<I18nextProvider i18n={i18n}>
			<Provider store={store}>
				<SidebarCommandMenuTrigger />
			</Provider>
		</I18nextProvider>,
	);
	return store;
}

const button = () => screen.getByRole("button");

describe("SidebarCommandMenuTrigger indicator", () => {
	it("follows the command menu's active sessions and clears when they are gone", () => {
		const store = renderTrigger();
		expect(button().querySelector("[data-trigger-indicator]")).toBeNull();
		expect(button().querySelector("[data-status]")).toBeNull();

		act(() => store.set(runningSessionPathsAtom, new Set(["/a"])));
		expect(button().querySelector('[data-status="active"]')).not.toBeNull();
		expect(button().getAttribute("title")).toContain("Running");

		act(() => store.set(attentionSessionPathsAtom, new Set(["/b"])));
		expect(button().querySelector('[data-trigger-indicator="unread"]')).not.toBeNull();
		expect(button().getAttribute("title")).toContain("Just finished");

		act(() => store.set(pendingInteractionPathsAtom, new Map([["/a", 1]])));
		expect(button().querySelector('[data-trigger-indicator="waiting"]')).not.toBeNull();

		act(() => {
			store.set(runningSessionPathsAtom, new Set());
			store.set(pendingInteractionPathsAtom, new Map());
			store.set(attentionSessionPathsAtom, new Set());
		});
		expect(button().querySelector("[data-trigger-indicator]")).toBeNull();
		expect(button().querySelector("[data-status]")).toBeNull();
	});
});
