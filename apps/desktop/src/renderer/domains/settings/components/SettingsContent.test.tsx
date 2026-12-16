// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsContent } from "./SettingsContent";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("SettingsContent", () => {
	it("coalesces top gradient sync into rAF, suppresses hover while scrolling, and avoids re-rendering children", () => {
		vi.useFakeTimers();
		const frames: FrameRequestCallback[] = [];
		vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
			frames.push(cb);
			return frames.length;
		});
		vi.stubGlobal("cancelAnimationFrame", vi.fn());

		let childRenders = 0;
		function SpyChild() {
			childRenders += 1;
			return <div>Content</div>;
		}

		const { container } = render(
			<SettingsContent>
				<SpyChild />
			</SettingsContent>,
		);

		const scroller = container.querySelector<HTMLElement>(".settings-scroll-surface");
		const topFade = container.querySelector<HTMLElement>("[data-settings-top-fade]");
		expect(scroller).not.toBeNull();
		expect(topFade).not.toBeNull();
		expect(topFade?.dataset.scrolled).toBe("false");
		expect(scroller?.style.maskImage).toBe("");
		expect(childRenders).toBe(1);

		Object.defineProperty(scroller, "scrollTop", { configurable: true, writable: true, value: 120 });
		fireEvent.scroll(scroller as HTMLElement);
		fireEvent.scroll(scroller as HTMLElement);

		expect(frames).toHaveLength(1);
		expect(scroller?.dataset.scrolling).toBe("true");
		frames.shift()?.(0);

		expect(topFade?.dataset.scrolled).toBe("true");
		expect(scroller?.style.maskImage).toBeFalsy();
		expect(scroller?.style.getPropertyValue("-webkit-mask-image")).toBeFalsy();
		expect(childRenders).toBe(1);

		vi.advanceTimersByTime(150);
		expect(scroller?.dataset.scrolling).toBeUndefined();

		(scroller as unknown as { scrollTop: number }).scrollTop = 0;
		fireEvent.scroll(scroller as HTMLElement);
		frames.shift()?.(16);
		expect(topFade?.dataset.scrolled).toBe("false");
		expect(childRenders).toBe(1);
	});

	it("omits the top fade overlay when fill is true", () => {
		const { container } = render(
			<SettingsContent fill>
				<div>Full page</div>
			</SettingsContent>,
		);

		expect(container.querySelector("[data-settings-top-fade]")).toBeNull();
		expect(container.querySelector(".overflow-hidden")).not.toBeNull();
	});
});
