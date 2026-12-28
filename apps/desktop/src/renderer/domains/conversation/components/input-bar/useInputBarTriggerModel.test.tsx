// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useInputBarTriggerModel } from "./useInputBarTriggerModel";

const focusInputEditor = vi.hoisted(() => vi.fn());

vi.mock("./editor/inputEditorHandle", async () => ({
	...(await vi.importActual<typeof import("./editor/inputEditorHandle")>("./editor/inputEditorHandle")),
	focusInputEditor,
}));

Object.defineProperty(window, "vetta", {
	configurable: true,
	value: {
		config: {
			get: vi.fn(async () => ({})),
			onShortcutsChanged: vi.fn(() => () => undefined),
		},
	},
});

function renderTriggerModel(overrides: Partial<Parameters<typeof useInputBarTriggerModel>[0]> = {}) {
	return renderHook(
		(props: { attentionDrawerTabId?: string | null; submitInputRequest?: number; canSend?: boolean }) =>
			useInputBarTriggerModel({
				hasSession: true,
				isStreaming: false,
				isEmpty: true,
				canSend: false,
				firstSuggestion: undefined,
				activeSession: { cwd: "C:/workspace", runtimeId: "runtime-1" },
				focusInputRequest: 0,
				onSend: vi.fn(async () => undefined),
				onAbort: vi.fn(async () => undefined),
				...overrides,
				...props,
			}),
		{
			initialProps: { attentionDrawerTabId: overrides.attentionDrawerTabId ?? null } as {
				attentionDrawerTabId?: string | null;
				submitInputRequest?: number;
				canSend?: boolean;
			},
		},
	);
}

describe("useInputBarTriggerModel", () => {
	beforeEach(() => focusInputEditor.mockClear());

	it("focuses the editor when the command button opens the slash panel", () => {
		const { result } = renderTriggerModel();

		// Mounting a ready session also requests focus; isolate the button interaction itself.
		focusInputEditor.mockClear();
		act(() => result.current.handlePlusClick());

		expect(result.current.slashOpen).toBe(true);
		expect(focusInputEditor).toHaveBeenCalledOnce();
	});

	it("submits once per request, and not when the composer mounts with an old request", () => {
		const sent: unknown[] = [];
		const onSend = async (text?: string) => {
			sent.push(text ?? "draft");
		};
		const { rerender } = renderTriggerModel({ onSend, canSend: true, isEmpty: false, submitInputRequest: 3 });
		expect(sent).toEqual([]);
		rerender({ submitInputRequest: 4 });
		rerender({ submitInputRequest: 4, canSend: false });
		rerender({ submitInputRequest: 4, canSend: true });
		expect(sent).toEqual(["draft"]);
	});

	it("reopens a dismissed @ panel after the trigger is deleted and pasted again", () => {
		const { result } = renderTriggerModel();
		const mention = { kind: "at", query: "research", length: 9 } as const;

		act(() => result.current.handleTriggerChange(mention));
		expect(result.current.atOpen).toBe(true);

		act(() => result.current.handleAtClose());
		expect(result.current.atOpen).toBe(false);

		act(() => result.current.handleTriggerChange(mention));
		expect(result.current.atOpen).toBe(false);

		act(() => result.current.handleTriggerChange(null));
		act(() => result.current.handleTriggerChange(mention));
		expect(result.current.atOpen).toBe(true);
	});

	it("auto-expands the drawer when a sandbox permission request arrives and collapses it when resolved", () => {
		const { result, rerender } = renderTriggerModel();
		expect(result.current.drawerActiveTab).toBeNull();

		rerender({ attentionDrawerTabId: "sandbox-permission" });
		expect(result.current.drawerActiveTab).toBe("sandbox-permission");

		// 用户手动收起后，同一个请求还在也不应该反复弹开。
		act(() => result.current.setDrawerActiveTab(null));
		expect(result.current.drawerActiveTab).toBeNull();

		rerender({ attentionDrawerTabId: null });
		expect(result.current.drawerActiveTab).toBeNull();
	});

	it("keeps another drawer tab open when the sandbox permission request resolves", () => {
		const { result, rerender } = renderTriggerModel({ attentionDrawerTabId: "sandbox-permission" });
		act(() => result.current.setDrawerActiveTab("queue"));

		rerender({ attentionDrawerTabId: null });
		expect(result.current.drawerActiveTab).toBe("queue");
	});
});
