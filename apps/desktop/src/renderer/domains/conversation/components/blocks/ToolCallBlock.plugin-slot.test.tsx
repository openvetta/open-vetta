// @vitest-environment jsdom
import { pluginToolCallSlotsAtom, type ToolCallBlock } from "@shared/store/atoms";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

import { ToolCallBlockViewHost } from "./ToolCallBlock";

vi.stubGlobal(
	"ResizeObserver",
	class {
		disconnect(): void {}
		observe(): void {}
		unobserve(): void {}
	},
);

afterEach(cleanup);

function renderCall(foldable: boolean): void {
	const store = createStore();
	store.set(pluginToolCallSlotsAtom, [
		{
			pluginId: "demo",
			slotId: "demo:card",
			toolName: "demo_create",
			component: ({ toolCall }) => <div>card {toolCall.status}</div>,
			foldable,
		},
	]);
	const block: ToolCallBlock = {
		type: "tool_call",
		toolCallId: "c1",
		toolName: "demo_create",
		args: {},
		status: "success",
		result: '{"note":"MODEL-ONLY"}',
	};
	render(
		<Provider store={store}>
			<ToolCallBlockViewHost block={block} />
		</Provider>,
	);
}

it("keeps a foldable plugin view behind its tool row and never shows the raw result", async () => {
	renderCall(true);
	const row = screen.getByRole("button");
	expect(row.getAttribute("aria-expanded")).toBe("false");
	expect(screen.queryByText("card success")).toBeNull();

	await userEvent.setup().click(row);
	expect(screen.getByText("card success")).toBeTruthy();
	expect(screen.queryByText(/MODEL-ONLY/)).toBeNull();
});

it("shows any other plugin view on its own, without a row to open", () => {
	renderCall(false);
	expect(screen.getByText("card success")).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();
});
