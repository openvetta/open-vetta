// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ScrollArea } from "./ScrollArea";

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			disconnect(): void {}
		},
	);
	vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(300);
	vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(100);
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ right: 500 } as DOMRect);
	host = document.body.appendChild(document.createElement("div"));
	root = createRoot(host);
	act(() =>
		root.render(
			<ScrollArea scrollbarInsetTop="7rem" data-testid="scroller">
				<p>content</p>
			</ScrollArea>,
		),
	);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const scroller = () => host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
const move = (target: Element, clientX: number) =>
	target.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX, clientY: 50 }));

it("follows the pointer: thin inside the app, thick over the track, hidden once it leaves", () => {
	move(document.body, 10);
	expect(scroller().getAttribute("data-scrollbar")).toBeNull();
	move(scroller(), 495);
	expect(scroller().getAttribute("data-scrollbar")).toBe("active");
	document.documentElement.dispatchEvent(new MouseEvent("mouseleave"));
	expect(scroller().getAttribute("data-scrollbar")).toBe("hidden");
});

it("fades the content but not the scrollbar, and starts the track below the inset", () => {
	expect(scroller().style.maskImage).toBe(
		"linear-gradient(to bottom, black 0%, black calc(100% - 28px), transparent 100%), linear-gradient(to left, black 10px, transparent 10px)",
	);
	expect(scroller().style.getPropertyValue("--presence-scrollbar-inset-top")).toBe("7rem");
});

it("applies no mask when fading is turned off, even with more content below", () => {
	act(() => root.render(<ScrollArea edges="none" data-testid="scroller">content</ScrollArea>));
	expect(scroller().style.maskImage).toBe("");
});
