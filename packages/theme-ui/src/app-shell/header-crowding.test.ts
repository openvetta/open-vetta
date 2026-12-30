// @vitest-environment jsdom

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leftHeaderChromeWidth, nextHeaderCrowded, useHeaderCrowding } from "./header-crowding";

describe("nextHeaderCrowded", () => {
	it("keeps the full button row on a wide header even when a long title fills the middle", () => {
		const wide = nextHeaderCrowded({
			crowded: false,
			containerWidth: 1200,
			leftChromeWidth: 72,
			currentRightWidth: 280,
			expandedRightWidth: 0,
		});
		expect(wide).toEqual({ crowded: false, expandedRightWidth: 280 });
	});

	it("collapses only when the left buttons and the right group no longer fit", () => {
		const packed = nextHeaderCrowded({
			crowded: false,
			containerWidth: 340,
			leftChromeWidth: 72,
			currentRightWidth: 280,
			expandedRightWidth: 0,
		});
		expect(packed).toEqual({ crowded: true, expandedRightWidth: 280 });
	});

	it("does not expand again just because collapsing the right group created space", () => {
		// 展开时右侧 280px，和左侧 72px 一起需要约 364px。收起后右侧只剩 96px，容器仍是 340px。
		const stillTight = nextHeaderCrowded({
			crowded: true,
			containerWidth: 340,
			leftChromeWidth: 72,
			currentRightWidth: 96,
			expandedRightWidth: 280,
		});
		expect(stillTight).toEqual({ crowded: true, expandedRightWidth: 280 });
	});

	it("expands once the full button row would fit again", () => {
		const released = nextHeaderCrowded({
			crowded: true,
			containerWidth: 420,
			leftChromeWidth: 72,
			currentRightWidth: 96,
			expandedRightWidth: 280,
		});
		expect(released.crowded).toBe(false);
		expect(released.expandedRightWidth).toBe(280);
	});

	it("ignores a header that has not been laid out yet", () => {
		expect(
			nextHeaderCrowded({
				crowded: false,
				containerWidth: 0,
				leftChromeWidth: 72,
				currentRightWidth: 280,
				expandedRightWidth: 0,
			}),
		).toEqual({ crowded: false, expandedRightWidth: 0 });
	});
});

describe("leftHeaderChromeWidth", () => {
	it("counts the full width that scrolling tabs ask for, but not a title that can be truncated", () => {
		const left = document.createElement("div");
		left.innerHTML = '<div data-header-demand="420"></div><span style="flex-shrink: 1">title</span>';
		document.body.append(left);
		expect(leftHeaderChromeWidth(left)).toBe(420);
		left.remove();
	});
});

describe("useHeaderCrowding", () => {
	let root: Root;
	let container: HTMLElement;
	const render = (element: ReactElement) => act(() => root.render(element));

	beforeEach(() => {
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
		container = document.createElement("div");
		document.body.append(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("collapses the right side when tabs replace a title that already filled the header", async () => {
		// 标题和标签都把左侧占满，尺寸没有变化，ResizeObserver 不会回调。
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe(): void {}
				disconnect(): void {}
			},
		);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(550);
		vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(240);
		function Header({ tabs }: { readonly tabs: boolean }) {
			const { crowded, leftRef, rightRef } = useHeaderCrowding();
			const left = tabs
				? createElement("div", { "data-header-demand": 440 })
				: createElement("span", { style: { flexShrink: 1 } }, "title");
			return createElement(
				"header",
				{ "data-crowded": crowded },
				createElement("div", { ref: leftRef }, left),
				createElement("div", { ref: rightRef }),
			);
		}
		render(createElement(Header, { tabs: false }));
		const crowded = () => container.querySelector("header")?.dataset.crowded;
		expect(crowded()).toBe("false");
		render(createElement(Header, { tabs: true }));
		await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
		expect(crowded()).toBe("true");
	});

	it("collapses the right side while the tabs still have room, and trims the tabs only when that is not enough", async () => {
		const resized = new Set<() => void>();
		vi.stubGlobal(
			"ResizeObserver",
			class {
				constructor(private readonly callback: () => void) {}
				observe(): void {
					resized.add(this.callback);
				}
				disconnect(): void {
					resized.delete(this.callback);
				}
			},
		);
		let width = 0;
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
		// 右侧展开 240，收起后 80。
		vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
			return this.closest("header")?.dataset.crowded === "true" ? 80 : 240;
		});
		function Header() {
			const { crowded, leftCrowded, leftRef, rightRef } = useHeaderCrowding();
			return createElement(
				"header",
				{ "data-crowded": crowded, "data-left": leftCrowded },
				createElement("div", { ref: leftRef }, createElement("div", { "data-header-demand": 440 })),
				createElement("div", { ref: rightRef }),
			);
		}
		width = 1000;
		render(createElement(Header));
		const at = async (next: number) => {
			width = next;
			// 两轮：右侧收起后的新尺寸会再触发一次测量。
			for (let round = 0; round < 2; round += 1) {
				await act(async () => {
					for (const callback of resized) callback();
					await new Promise((resolve) => setTimeout(resolve, 30));
				});
			}
			const { crowded, left } = container.querySelector("header")?.dataset ?? {};
			return { right: crowded, left };
		};
		expect(await at(800)).toEqual({ right: "false", left: "false" });
		expect(await at(760)).toEqual({ right: "true", left: "false" });
		expect(await at(560)).toEqual({ right: "true", left: "false" });
		expect(await at(500)).toEqual({ right: "true", left: "true" });
		expect(await at(1000)).toEqual({ right: "false", left: "false" });
	});
});
