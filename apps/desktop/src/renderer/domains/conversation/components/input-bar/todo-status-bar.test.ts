// @vitest-environment happy-dom

import { TodoStatusBarView, type TodoStatusItem } from "@vetta-org/theme-ui/chat";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const LABELS = {
	trigger: "待办",
	allDone: "全部完成",
	panelTitle: "待办清单",
	openPanel: "在面板中打开",
	statusDone: "已完成",
	statusInProgress: "进行中",
	statusPending: "待办",
};

const ITEMS: TodoStatusItem[] = [
	{ id: 1, content: "完成数学题一", status: "done" },
	{ id: 2, content: "完成数学题二", status: "in_progress" },
	{ id: 3, content: "完成数学题三", status: "pending" },
];

function render(items: readonly TodoStatusItem[], onOpenPanel?: () => void, className?: string) {
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	act(() => {
		root.render(createElement(TodoStatusBarView, { items, labels: LABELS, onOpenPanel, className }));
	});
	return {
		container,
		trigger: () => container.querySelector<HTMLButtonElement>("button[aria-label='待办']"),
		cleanup: () => {
			act(() => root.unmount());
			container.remove();
		},
	};
}

describe("TodoStatusBarView", () => {
	it("shows progress and the in-progress item on the trigger", () => {
		const view = render(ITEMS);
		const trigger = view.trigger();
		expect(trigger?.textContent).toContain("1/3");
		expect(trigger?.textContent).toContain("完成数学题二");
		view.cleanup();
	});

	it("falls back to the all-done label once every item is done", () => {
		const view = render(ITEMS.map((item) => ({ ...item, status: "done" as const })));
		expect(view.trigger()?.textContent).toContain("3/3");
		expect(view.trigger()?.textContent).toContain("全部完成");
		view.cleanup();
	});

	it("lets the host row own the spacing so the trigger lines up with its neighbours", () => {
		// 输入框下沿那一行把待办条和底部面板 pill 并排居中；待办条自带的上内边距会让它单独下沉。
		const standalone = render(ITEMS);
		expect(standalone.container.firstElementChild?.className).toContain("pt-1.5");
		standalone.cleanup();

		const inRow = render(ITEMS, undefined, "p-0");
		const wrapper = inRow.container.firstElementChild;
		expect(wrapper?.className).not.toContain("pt-1.5");
		expect(wrapper?.className).not.toContain("px-1");
		inRow.cleanup();
	});

	it("renders nothing without todos", () => {
		const view = render([]);
		expect(view.container.textContent).toBe("");
		view.cleanup();
	});

	it("opens the shared bubble anchored above the trigger, like the composer's other popovers", () => {
		const view = render(ITEMS);
		act(() => {
			view.trigger()?.click();
		});

		const bubble = document.querySelector<HTMLElement>('[data-slot="popover-bubble"]');
		expect(bubble).not.toBeNull();
		expect(bubble?.dataset.side).toBe("top");
		// 玻璃外观（flat 在深色下分不清边界），但底色接近不透明，底下的消息不透出来。
		expect(bubble?.dataset.variant).toBe("glass");
		const surface = bubble?.querySelector<HTMLElement>('[data-slot="bubble-surface"]');
		expect(surface?.style.getPropertyValue("--bubble-surface-mix")).toBe("95%");
		expect(document.querySelector('[data-slot="popover-content"]')).toBeNull();
		view.cleanup();
	});

	it("marks the in-progress item with the shared pulsing dot instead of a spinning arc", () => {
		// 宿主动画是 12 步/秒，旋转在这个帧率下一格一格跳，看着像掉帧；扩散波纹在低帧率下仍连贯。
		const view = render(ITEMS);
		act(() => {
			view.trigger()?.click();
		});

		const bubble = document.querySelector<HTMLElement>('[data-slot="popover-bubble"]');
		const activeRow = Array.from(bubble?.querySelectorAll("li") ?? []).find((row) =>
			row.textContent?.includes("完成数学题二"),
		);
		expect(activeRow?.querySelector('[data-status="active"] .activity-dot-halo')).not.toBeNull();
		expect(bubble?.querySelector(".todo-marker-spin")).toBeNull();
		view.cleanup();
	});

	it("opens a popover listing every item and can jump to the activity panel", () => {
		const onOpenPanel = vi.fn();
		const view = render(ITEMS, onOpenPanel);
		act(() => {
			view.trigger()?.click();
		});

		const popover = document.querySelector("[data-radix-popper-content-wrapper]") ?? document.body;
		for (const item of ITEMS) {
			expect(popover.textContent).toContain(item.content);
		}
		expect(popover.textContent).toContain("待办清单");

		const openPanelButton = Array.from(popover.querySelectorAll("button")).find((button) =>
			button.textContent?.includes("在面板中打开"),
		);
		act(() => {
			openPanelButton?.click();
		});
		expect(onOpenPanel).toHaveBeenCalledOnce();
		view.cleanup();
	});
});
