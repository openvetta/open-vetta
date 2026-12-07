// @vitest-environment jsdom

import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContextRingView, type ContextRingViewProps } from "./ContextRingView";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Radix 的定位靠 floating-ui 的 autoUpdate，jsdom 没有 ResizeObserver。
if (typeof globalThis.ResizeObserver === "undefined") {
	class NoopResizeObserver implements ResizeObserver {
		observe(): void {}
		unobserve(): void {}
		disconnect(): void {}
	}
	Object.assign(globalThis, { ResizeObserver: NoopResizeObserver });
}

// 同一批 jsdom 版本也没有 PointerEvent，而 Radix 靠它区分鼠标与触摸。
if (typeof globalThis.PointerEvent === "undefined") {
	class MousePointerEvent extends MouseEvent {
		readonly pointerType: string;
		constructor(type: string, init: MouseEventInit & { pointerType?: string } = {}) {
			super(type, init);
			this.pointerType = init.pointerType ?? "mouse";
		}
	}
	Object.assign(globalThis, { PointerEvent: MousePointerEvent });
}

const TOOLTIP = "上下文已使用 234k tokens（22.4%，1.0M 窗口）";

describe("ContextRingView tooltip", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("悬停提示挂在 body 上，不留在输入栏那一列里被裁掉、被活动面板盖住", async () => {
		const container = document.createElement("div");
		document.body.append(container);
		const root = createRoot(container);
		await act(async () => root.render(view()));

		const trigger = container.firstElementChild;
		if (!(trigger instanceof HTMLElement)) throw new Error("missing ring trigger");
		await act(async () => {
			trigger.dispatchEvent(pointerEvent("pointerover", true));
			vi.advanceTimersByTime(300);
		});

		// 与输入栏其他悬停提示同一种气泡。
		const tip = document.querySelector('[data-slot="tooltip"]');
		expect(tip?.textContent).toBe(TOOLTIP);
		// 关键断言：提示不是触发器的后代。留在原地的话父级的 overflow-clip 会裁掉它，
		// isolate 又把它关在自己的层里，压不过右边的活动面板。
		expect(container.contains(tip as Node)).toBe(false);
		expect(document.body.contains(tip as Node)).toBe(true);

		await act(async () => root.unmount());
		container.remove();
	});

	it("悬停卡片列出读数与用量，点底部的入口打开构成并收起卡片", async () => {
		const container = document.createElement("div");
		document.body.append(container);
		const root = createRoot(container);
		const opened: string[] = [];
		await act(async () =>
			root.render(
				view({
					hint: { title: "上下文", value: "22%", detail: "234k / 1.0M tokens", action: "查看构成", percent: 22.4 },
					onHintAction: () => opened.push("details"),
				}),
			),
		);
		const trigger = container.firstElementChild;
		if (!(trigger instanceof HTMLElement)) throw new Error("missing ring trigger");
		await act(async () => {
			trigger.dispatchEvent(pointerEvent("pointerover", true));
			vi.advanceTimersByTime(300);
		});

		const card = document.querySelector("[data-context-ring-hint]");
		expect(card?.textContent).toContain("上下文");
		expect(card?.textContent).toContain("22%");
		expect(card?.textContent).toContain("234k / 1.0M tokens");

		const action = [...document.querySelectorAll("button")].find((node) => node.textContent === "查看构成");
		if (!action) throw new Error("missing action");
		await act(async () => {
			action.click();
			vi.advanceTimersByTime(300);
		});
		expect(opened).toEqual(["details"]);
		expect(document.querySelector("[data-context-ring-hint]")).toBeNull();

		await act(async () => root.unmount());
		container.remove();
	});
});

function view(extra: Partial<ContextRingViewProps> = {}): ReactElement {
	return createElement(ContextRingView, {
		percent: 22.4,
		offset: 10,
		color: "currentColor",
		isCompacting: false,
		tooltip: TOOLTIP,
		...extra,
	});
}

function pointerEvent(type: string, bubbles: boolean): PointerEvent {
	return new PointerEvent(type, { bubbles, pointerType: "mouse", clientX: 0, clientY: 0 });
}
