// @vitest-environment jsdom
import type { InputSegment } from "@shared/lib/input-tokens";
import { inputSegmentsAtom, inputValueAtom } from "@shared/store/atoms";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, expect, it } from "vitest";
import { useMessageSelectionContextMenu } from "./useMessageSelectionContextMenu";

afterEach(() => {
	cleanup();
	window.getSelection()?.removeAllRanges();
});

function Harness() {
	const menu = useMessageSelectionContextMenu();
	return (
		<div ref={menu.containerRef} onContextMenuCapture={menu.onContextMenuCapture}>
			<p>选中的回复</p>
			{menu.selection ? (
				<button type="button" onClick={menu.onAddToInput}>
					add
				</button>
			) : null}
		</div>
	);
}

function addSelectionTo(draft: string, segments: InputSegment[]) {
	const store = createStore();
	store.set(inputValueAtom, draft);
	store.set(inputSegmentsAtom, segments);
	render(
		<Provider store={store}>
			<Harness />
		</Provider>,
	);
	const text = screen.getByText("选中的回复");
	const range = document.createRange();
	range.selectNodeContents(text);
	window.getSelection()?.addRange(range);
	fireEvent.contextMenu(text);
	fireEvent.click(screen.getByRole("button", { name: "add" }));
	return store;
}

it("输入框为空时，添加的文字就是全部内容", () => {
	expect(addSelectionTo("", []).get(inputValueAtom)).toBe("选中的回复");
});

it("已经写了一半的草稿和其中的文件引用都保留，选中的文字接在后面", () => {
	const file: InputSegment = { kind: "file", path: "/work/a.ts", isDirectory: false };
	const store = addSelectionTo("看 @/work/a.ts", [{ kind: "text", text: "看 " }, file]);
	expect(store.get(inputValueAtom)).toBe("看 @/work/a.ts\n选中的回复");
	expect(store.get(inputSegmentsAtom)).toContainEqual(file);
});
