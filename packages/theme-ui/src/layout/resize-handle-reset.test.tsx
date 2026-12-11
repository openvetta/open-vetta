// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { ResizeHandle } from "./ResizeHandle";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DEFAULT_WIDTH = 360;
const USER_WIDTH = 520;

// 和宿主一样：拖动累加宽度，双击回到默认宽度；把面板当前宽度与是否在拖动渲染出来。
function Panel() {
	const [width, setWidth] = useState(USER_WIDTH);
	const [dragging, setDragging] = useState(false);
	return createElement(
		"section",
		{ "data-width": width, "data-dragging": dragging },
		createElement(ResizeHandle, {
			side: "left",
			onResizeStart: () => setDragging(true),
			onResize: (delta: number) => setWidth((current) => current + delta),
			onResizeEnd: () => setDragging(false),
			onReset: () => setWidth(DEFAULT_WIDTH),
		}),
	);
}

// 双击把手是「恢复默认尺寸」的常见约定；宿主据此把活动面板回到当前标签卡的默认宽度。
it("双击把手触发 onReset，不当作一次拖动", () => {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	act(() => root.render(createElement(Panel)));

	const panel = host.querySelector<HTMLElement>("section");
	const handle = host.querySelector<HTMLElement>("[data-resize-handle]");
	expect(panel?.dataset.width).toBe(String(USER_WIDTH));
	act(() => {
		handle?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
	});

	// 面板正好落在默认宽度：没有叠加任何拖动位移，也没有进入拖动态（不挂拖动遮罩、不锁选区）。
	expect(panel?.dataset.width).toBe(String(DEFAULT_WIDTH));
	expect(panel?.dataset.dragging).toBe("false");
	expect(document.body.children).toHaveLength(1);
	expect(document.body.style.userSelect).toBe("");
	act(() => root.unmount());
	host.remove();
});

// 宿主样式靠 <html data-resizing> 在拖动期间关掉昂贵的蒙版效果，松手必须摘掉，否则效果再也回不来。
it("拖动期间在 <html> 上挂 data-resizing，松手后摘掉", () => {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	act(() => root.render(createElement(Panel)));
	const handle = host.querySelector<HTMLElement>("[data-resize-handle]");

	expect(document.documentElement.hasAttribute("data-resizing")).toBe(false);
	act(() => {
		handle?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 100 }));
	});
	expect(document.documentElement.hasAttribute("data-resizing")).toBe(true);
	act(() => {
		document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
	});
	expect(document.documentElement.hasAttribute("data-resizing")).toBe(false);

	act(() => root.unmount());
	host.remove();
});
