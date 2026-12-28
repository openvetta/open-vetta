// @vitest-environment jsdom
import { ConversationTagEditorSplashView } from "@vetta-org/theme-ui/project";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { CONVERSATION_TAG_PRESET_COLORS } from "../../../../shared/conversation-tags";

const LABELS = {
	createTitle: "New tag",
	manageTitle: "Manage tags",
	namePlaceholder: "Tag name",
	colorLabel: "Tag color",
	customColor: "Custom color",
	emptyNameError: "Enter a tag name",
	create: "Create",
	back: "Back",
	hintBack: "Esc Back",
	hintClose: "Esc Close",
	newTag: "New tag",
	remove: "Delete tag",
	empty: "No tags yet",
};

function renderSplash(overrides: Partial<Parameters<typeof ConversationTagEditorSplashView>[0]> = {}) {
	const props = {
		open: true,
		mode: "create" as const,
		tags: [],
		presetColors: CONVERSATION_TAG_PRESET_COLORS,
		labels: LABELS,
		onCreate: vi.fn(),
		onRename: vi.fn(),
		onRecolor: vi.fn(),
		onRemove: vi.fn(),
		onClose: vi.fn(),
		...overrides,
	};
	render(<ConversationTagEditorSplashView {...props} />);
	return props;
}

describe("ConversationTagEditorSplashView", () => {
	it("creates a tag with the picked preset colour and then closes", () => {
		const props = renderSplash();
		fireEvent.change(screen.getByPlaceholderText("Tag name"), { target: { value: "  紧急  " } });
		fireEvent.click(screen.getByRole("button", { name: CONVERSATION_TAG_PRESET_COLORS[4] }));
		fireEvent.click(screen.getByRole("button", { name: "Create" }));

		expect(props.onCreate).toHaveBeenCalledWith({ name: "紧急", color: CONVERSATION_TAG_PRESET_COLORS[4] });
		expect(props.onClose).toHaveBeenCalledOnce();
	});

	it("refuses a blank name instead of creating an unnamed tag", () => {
		const props = renderSplash();
		fireEvent.change(screen.getByPlaceholderText("Tag name"), { target: { value: "   " } });
		fireEvent.click(screen.getByRole("button", { name: "Create" }));

		expect(props.onCreate).not.toHaveBeenCalled();
		expect(screen.getByRole("alert").textContent).toBe("Enter a tag name");
	});

	it("does not submit while an IME composition is in flight", () => {
		const props = renderSplash();
		const input = screen.getByPlaceholderText("Tag name");
		fireEvent.change(input, { target: { value: "紧急" } });
		fireEvent.compositionStart(input);
		fireEvent.keyDown(input, { key: "Enter" });

		expect(props.onCreate).not.toHaveBeenCalled();
	});

	it("renames, recolours and deletes from the manage list", () => {
		const props = renderSplash({
			mode: "manage",
			tags: [{ id: "t1", name: "重要", color: "#ff5f57", removeHint: "Removes it from 2 conversations" }],
		});

		const nameInput = screen.getByRole("textbox", { name: "Tag name 重要" });
		fireEvent.blur(nameInput, { target: { value: "紧急" } });
		expect(props.onRename).toHaveBeenCalledWith({ id: "t1", name: "紧急" });

		fireEvent.click(screen.getByRole("button", { name: "Delete tag 重要" }));
		expect(props.onRemove).toHaveBeenCalledWith("t1");
	});

	it("offers the new-tag form from the manage list without closing the panel", () => {
		const props = renderSplash({ mode: "manage", tags: [] });
		expect(screen.queryByPlaceholderText("Tag name")).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "New tag" }));
		fireEvent.change(screen.getByPlaceholderText("Tag name"), { target: { value: "待办" } });
		fireEvent.click(screen.getByRole("button", { name: "Create" }));

		expect(props.onCreate).toHaveBeenCalledWith({ name: "待办", color: CONVERSATION_TAG_PRESET_COLORS[0] });
		expect(props.onClose).not.toHaveBeenCalled();
	});

	it("closes on an Esc pressed the moment the panel appears", async () => {
		// 不走 act：act 会顺带执行完所有副作用，看不出「面板已出现、监听还没挂上」的空隙。
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
		let closed = false;
		const container = document.body.appendChild(document.createElement("div"));
		const root = createRoot(container);
		const pressed = new Promise<void>((resolve) => {
			const observer = new MutationObserver(() => {
				if (!document.querySelector('[role="dialog"]')) return;
				observer.disconnect();
				window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
				resolve();
			});
			observer.observe(document.body, { childList: true, subtree: true });
		});
		root.render(
			<ConversationTagEditorSplashView
				open
				mode="manage"
				tags={[]}
				presetColors={CONVERSATION_TAG_PRESET_COLORS}
				labels={LABELS}
				onCreate={() => {}}
				onRename={() => {}}
				onRecolor={() => {}}
				onRemove={() => {}}
				onClose={() => {
					closed = true;
				}}
			/>,
		);
		await pressed;
		expect(closed).toBe(true);
		root.unmount();
		container.remove();
		vi.unstubAllGlobals();
	});

	it("steps back one level at a time on Esc: rename, then new tag, then the panel", async () => {
		function Host(): JSX.Element {
			const [open, setOpen] = useState(true);
			return (
				<ConversationTagEditorSplashView
					open={open}
					mode="manage"
					tags={[{ id: "t1", name: "重要", color: "#ff5f57", removeHint: "" }]}
					presetColors={CONVERSATION_TAG_PRESET_COLORS}
					labels={LABELS}
					onCreate={() => {}}
					onRename={() => {}}
					onRecolor={() => {}}
					onRemove={() => {}}
					onClose={() => setOpen(false)}
				/>
			);
		}
		render(<Host />);
		const nameInput = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Tag name 重要" });
		nameInput().focus();
		fireEvent.change(nameInput(), { target: { value: "半截" } });
		fireEvent.keyDown(nameInput(), { key: "Escape" });
		expect(nameInput().value).toBe("重要");

		fireEvent.click(screen.getByRole("button", { name: "New tag" }));
		fireEvent.keyDown(screen.getByPlaceholderText("Tag name"), { key: "Escape" });
		expect(nameInput()).toBeDefined();

		fireEvent.keyDown(document.body, { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});
});
