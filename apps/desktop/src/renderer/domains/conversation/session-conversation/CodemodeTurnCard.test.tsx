// @vitest-environment jsdom
import type { ToolCallBlock } from "@shared/store/atoms";
import { chatMessagesAtom, type ChatConversationItem } from "@shared/store/chat-atoms";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) =>
			values ? `${key}(${Object.values(values).join(",")})` : key,
	}),
}));

import { CodemodeTurnCard } from "./CodemodeTurnCard";

class TestResizeObserver implements ResizeObserver {
	disconnect(): void {}
	observe(): void {}
	unobserve(): void {}
}

vi.stubGlobal("ResizeObserver", TestResizeObserver);

afterEach(cleanup);

type Call = { toolName: string; inputPreview: string; status: "ok" | "error"; durationMs: number; summary: string; resultChars: number };

function call(path: string, resultChars: number, status: Call["status"] = "ok"): Call {
	return { toolName: "read", inputPreview: JSON.stringify({ path }), status, durationMs: 10, summary: "", resultChars };
}

function codemode(id: string, description: string, calls: Call[], overrides: Partial<ToolCallBlock> = {}): ToolCallBlock {
	return {
		type: "tool_call",
		toolCallId: id,
		toolName: "codemode",
		args: { description, code: "return 1" },
		status: "success",
		result: "x".repeat(100),
		uiDetails: { codemode: { kind: "codemode", calls, durationMs: 800 } },
		...overrides,
	};
}

function feed(...blocks: ToolCallBlock[]): ChatConversationItem[] {
	return [
		{ kind: "user", id: "u1", role: "user", deliveryPhase: "completed", text: "go" },
		{ kind: "agent", id: "a1", role: "assistant", phase: "completed", blocks },
	] as ChatConversationItem[];
}

function renderCard(items: ChatConversationItem[]) {
	const store = createStore();
	store.set(chatMessagesAtom, items);
	const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
	return render(<CodemodeTurnCard />, { wrapper });
}

describe("CodemodeTurnCard", () => {
	it("renders nothing when the latest turn has no codemode call", () => {
		const { container } = renderCard(feed({ ...codemode("c1", "x", []), toolName: "read" }));
		expect(container.textContent).toBe("");
	});

	it("ignores codemode calls of an earlier turn", () => {
		const items = [...feed(codemode("old", "old run", [])), ...feed()].map((item, index) => ({ ...item, id: `i${index}` }));
		const { container } = renderCard(items as ChatConversationItem[]);
		expect(container.textContent).toBe("");
	});

	it("draws flat: no border, no card background, no divider lines", () => {
		const { container } = renderCard(feed(codemode("c1", "read two files", [call("a.ts", 30000), call("b.ts", 18200)])));

		expect(container.innerHTML).not.toMatch(/\bborder(-|\b)|\bbg-card|\bdivide-|\bring-/);
		expect(screen.getByText("Codemode")).toBeTruthy();
		expect(screen.getByText("codemodeTurn.badge")).toBeTruthy();
		expect(screen.getByText("codemodeTurn.scripts(1) · codemodeTurn.calls(2) · 800ms")).toBeTruthy();
		expect(screen.getByText("codemodeTurn.value(48.2k,100)")).toBeTruthy();
	});

	it("keeps rows closed and opens the clicked run on a stage with its calls and error", async () => {
		renderCard(
			feed(
				codemode("c1", "first", [call("one.ts", 10)]),
				codemode("c2", "second", [call("two.ts", 10, "error")], {
					status: "error",
					isError: true,
					uiDetails: {
						codemode: {
							kind: "codemode",
							calls: [call("two.ts", 10, "error")],
							durationMs: 1600,
							error: { kind: "script", message: "boom" },
						},
					},
				}),
				codemode("c3", "third", [call("three.ts", 10)]),
			),
		);

		expect(screen.getByText("codemodeTurn.scripts(3) · codemodeTurn.calls(3) · 3.2s")).toBeTruthy();
		const rows = screen.getAllByRole("button");
		expect(within(rows[1] as HTMLElement).getByText("codemodeTurn.state.failed")).toBeTruthy();
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.queryByText("two.ts")).toBeNull();

		await userEvent.click(rows[1] as HTMLElement);
		const stage = screen.getByRole("dialog");
		expect(within(stage).getByText("two.ts")).toBeTruthy();
		expect(within(stage).getByText(": boom")).toBeTruthy();
		expect(within(stage).queryByText("one.ts")).toBeNull();

		await userEvent.click(within(stage).getByRole("button", { name: "codemodeStage.close" }));
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("shows a running script as running with no call count", () => {
		renderCard(feed(codemode("c1", "working", [], { status: "pending", result: undefined, uiDetails: undefined })));

		expect(screen.getByText("codemodeTurn.state.running")).toBeTruthy();
		expect(screen.queryByText(/codemodeTurn.value/)).toBeNull();
		expect(screen.getByText("codemodeTurn.scripts(1) · codemodeTurn.calls(0)")).toBeTruthy();
	});

	it("folds runs beyond the first three once there are more than four", async () => {
		const runs = Array.from({ length: 6 }, (_, i) => codemode(`c${i}`, `run ${i + 1}`, [call(`f${i}.ts`, 1)]));
		renderCard(feed(...runs));

		expect(screen.getAllByRole("button", { name: /run \d/ })).toHaveLength(3);
		await userEvent.click(screen.getByRole("button", { name: "codemodeTurn.showRest(3)" }));
		expect(screen.getAllByRole("button", { name: /run \d/ })).toHaveLength(6);
		expect(screen.queryByRole("button", { name: /codemodeTurn.showRest/ })).toBeNull();
	});

	it("lists all four runs without folding", () => {
		renderCard(feed(...Array.from({ length: 4 }, (_, i) => codemode(`c${i}`, `run ${i + 1}`, []))));
		expect(screen.getAllByRole("button", { name: /run \d/ })).toHaveLength(4);
		expect(screen.queryByText(/codemodeTurn.showRest/)).toBeNull();
	});

	it("falls back to the first script line when the model gave no description", () => {
		renderCard(feed(codemode("c1", "", [], { args: { code: "\n  const a = 1;\n" } })));
		expect(screen.getByRole("button", { name: /const a = 1;/ })).toBeTruthy();
	});
});
