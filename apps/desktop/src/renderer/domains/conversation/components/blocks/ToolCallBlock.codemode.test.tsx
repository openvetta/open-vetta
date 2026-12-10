// @vitest-environment jsdom
import type { ToolCallBlock } from "@shared/store/atoms";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

import { EmbeddedToolCallBlockView } from "./ToolCallBlock";

afterEach(cleanup);

function Wrapper({ children }: { children: ReactNode }) {
	return <Provider store={createStore()}>{children}</Provider>;
}

const code = Array.from({ length: 12 }, (_, i) => `const line${i} = ${i};`).join("\n");

function block(overrides: Partial<ToolCallBlock> = {}): ToolCallBlock {
	return {
		type: "tool_call",
		toolCallId: "cm-1",
		toolName: "codemode",
		args: { description: "count lines", code },
		status: "error",
		isError: true,
		result: "partial output\nScript error: boom",
		uiDetails: {
			codemode: {
				kind: "codemode",
				durationMs: 80,
				calls: [
					{ toolName: "read", inputPreview: '{"path":"a.ts"}', status: "ok", durationMs: 12, summary: "FILE-SUMMARY", resultChars: 40 },
					{ toolName: "bash", inputPreview: '{"command":"nope"}', status: "error", durationMs: 1500, summary: "exit 127", resultChars: 8 },
				],
				error: { kind: "script", message: "boom is not defined" },
			},
		},
		...overrides,
	};
}

describe("codemode card", () => {
	it("shows the collapsed script, each nested call, the model-visible result and the script error", async () => {
		render(<EmbeddedToolCallBlockView block={block()} />, { wrapper: Wrapper });

		// The caption counts the whole 12-line script even though only 8 lines show.
		expect(screen.getByText(new RegExp(`^12 textPreview.lineUnit · ${code.length} textPreview.characterUnit$`))).toBeTruthy();
		expect(screen.getByText(/const line0/)).toBeTruthy();
		expect(screen.queryByText(/const line11/)).toBeNull();
		await userEvent.click(screen.getByRole("button", { name: "codemodeView.showAll" }));
		expect(screen.getByText(/const line11/)).toBeTruthy();

		expect(screen.getByRole("img", { name: "codemodeView.statusOk" })).toBeTruthy();
		expect(screen.getByRole("img", { name: "codemodeView.statusError" })).toBeTruthy();
		// Rows show the main argument, not the raw JSON.
		expect(screen.getByText("a.ts")).toBeTruthy();
		expect(screen.getByText("nope")).toBeTruthy();
		expect(screen.queryByText('{"path":"a.ts"}')).toBeNull();
		expect(screen.getByText("1.5s")).toBeTruthy();
		// A failed call shows its summary right away; a successful one keeps it behind the row.
		expect(screen.getByText("exit 127")).toBeTruthy();
		expect(screen.getByText("FILE-SUMMARY").closest("details")?.open).toBe(false);

		expect(screen.getByText("codemodeView.errorKind.script")).toBeTruthy();
		expect(screen.getByText(": boom is not defined")).toBeTruthy();
		expect(screen.getByText(/partial output/)).toBeTruthy();
	});

	it("renders a finished script that made no calls and printed nothing", () => {
		render(
			<EmbeddedToolCallBlockView
				block={block({
					status: "success",
					isError: false,
					result: "",
					args: { code: "1+1" },
					uiDetails: { codemode: { kind: "codemode", calls: [], durationMs: 3 } },
				})}
			/>,
			{ wrapper: Wrapper },
		);
		expect(screen.getByText("codemodeView.noCalls")).toBeTruthy();
		expect(screen.getByText("codemodeView.noOutput")).toBeTruthy();
	});

	it("falls back to the plain result when details and code are missing", () => {
		render(<EmbeddedToolCallBlockView block={block({ args: {}, uiDetails: undefined, result: "plain text" })} />, {
			wrapper: Wrapper,
		});
		expect(screen.getByText("plain text")).toBeTruthy();
		expect(screen.queryByText("codemodeView.script")).toBeNull();
	});
});
