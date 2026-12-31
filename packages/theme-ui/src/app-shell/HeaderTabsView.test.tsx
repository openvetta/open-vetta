// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeaderTabsView } from "./HeaderTabsView";
import { leftHeaderChromeWidth } from "./header-crowding";

const TABS = ["all", "dev", "design"].map((key) => ({ key, label: key.toUpperCase() }));

describe("HeaderTabsView", () => {
	let host: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
		host = document.body.appendChild(document.createElement("div"));
		root = createRoot(host);
	});
	afterEach(() => {
		act(() => root.unmount());
		host.remove();
		vi.restoreAllMocks();
	});

	it("reports the width of every tab, so the right side of the header gives way before tabs scroll", () => {
		vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(640);
		act(() => root.render(<HeaderTabsView label="Category" tabs={TABS} active="all" onSelect={() => {}} />));
		expect(leftHeaderChromeWidth(host)).toBe(640);
	});

	it("turns a vertical wheel into horizontal scrolling and moves between tabs with the arrow keys", () => {
		const onSelect = vi.fn();
		act(() => root.render(<HeaderTabsView label="Category" tabs={TABS} active="all" onSelect={onSelect} />));
		const list = host.querySelector<HTMLElement>('[role="tablist"]');
		const strip = list?.firstElementChild as HTMLElement;
		const before = strip.scrollLeft;
		act(() => {
			strip.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true }));
		});
		expect(strip.scrollLeft - before).toBe(40);

		act(() => {
			list?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
		});
		expect(onSelect).toHaveBeenLastCalledWith("design");
		expect(document.activeElement?.textContent).toBe("DESIGN");
	});
});
