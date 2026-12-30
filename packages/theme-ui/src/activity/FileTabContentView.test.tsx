// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { FileTabContentView } from "./FileTabContentView";

it("keeps the resize handle outside the tree column so it cannot cover the tree scrollbar", () => {
	(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	let treeWidth = 220;
	const render = (showTree: boolean, showPreview: boolean) =>
		act(() =>
			root.render(
				<FileTabContentView
					showTree={showTree}
					showPreview={showPreview}
					treeWidth={220}
					onTreeResize={(delta) => {
						treeWidth += delta;
					}}
					tree={<div data-testid="tree" />}
					preview={<div data-testid="preview" />}
				/>,
			),
		);
	const handle = () => host.querySelector("[data-resize-handle]");

	render(true, true);
	const column = host.querySelector<HTMLElement>('[style*="220px"]');
	expect(column?.querySelector('[data-testid="tree"]')).not.toBeNull();
	expect(handle()).not.toBeNull();
	expect(column?.contains(handle())).toBe(false);

	// 把手往右拖，树变宽。
	vi.stubGlobal("requestAnimationFrame", () => 1);
	vi.stubGlobal("cancelAnimationFrame", () => {});
	act(() => {
		handle()?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 220 }));
		document.dispatchEvent(new MouseEvent("pointermove", { clientX: 250 }));
		document.dispatchEvent(new MouseEvent("pointerup", { clientX: 250 }));
	});
	expect(treeWidth).toBe(250);
	vi.unstubAllGlobals();

	render(false, true);
	expect(handle()).toBeNull();
	render(true, false);
	expect(handle()).toBeNull();
	act(() => root.unmount());
	host.remove();
});
