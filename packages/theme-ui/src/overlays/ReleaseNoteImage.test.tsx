// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReleaseNoteMarkdown } from "./ReleaseNoteMarkdown";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const URL_ZH = "https://github.com/openvetta/open-vetta/releases/download/v0.6.34/whats-new-zh.webp";
const mounted: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
	for (const { root, container } of mounted.splice(0)) {
		act(() => root.unmount());
		container.remove();
	}
});

function mount(note: string, onOpenImage?: (image: { src: string; alt: string }) => void): HTMLDivElement {
	const container = document.createElement("div");
	document.body.append(container);
	const root = createRoot(container);
	mounted.push({ root, container });
	act(() => root.render(<ReleaseNoteMarkdown onOpenImage={onOpenImage}>{note}</ReleaseNoteMarkdown>));
	return container;
}

describe("release note images", () => {
	it("shows the image once it has loaded", () => {
		const container = mount(`![本版介绍](${URL_ZH})\n\n- 一条`);
		const image = container.querySelector("img") as HTMLImageElement;
		expect(image.classList.contains("hidden")).toBe(true);

		act(() => {
			image.dispatchEvent(new Event("load"));
		});

		expect(image.classList.contains("hidden")).toBe(false);
		expect(image.dataset.releaseImage).toBe("loaded");
	});

	it("renders as if there were no image when loading fails, keeping the text", () => {
		const container = mount(`[![本版介绍](${URL_ZH})](${URL_ZH})\n\n- 一条`);
		const image = container.querySelector("img") as HTMLImageElement;

		act(() => {
			image.dispatchEvent(new Event("error"));
		});

		expect(container.querySelector("img")).toBeNull();
		expect(container.textContent?.trim()).toBe("一条");
		// 只装着配图的段落要收起边距，否则失败后会多出一段空白。
		const paragraph = container.querySelector("p") as HTMLParagraphElement;
		expect(paragraph.querySelector('[data-release-image="failed"]')).not.toBeNull();
		expect(paragraph.className).toContain("[&:has([data-release-image])]:my-0");
	});

	it("opens the loaded image in the host lightbox instead of following the GitHub link", () => {
		const onOpenImage = vi.fn();
		const container = mount(`[![本版介绍](${URL_ZH})](${URL_ZH})`, onOpenImage);
		const image = container.querySelector("img") as HTMLImageElement;
		const button = container.querySelector("button") as HTMLButtonElement;
		expect(button.className).toBe("hidden");

		act(() => {
			image.dispatchEvent(new Event("load"));
		});
		expect(button.className).toContain("cursor-zoom-in");
		expect(button.getAttribute("aria-label")).toBe("本版介绍");

		const click = new MouseEvent("click", { bubbles: true, cancelable: true });
		act(() => {
			button.dispatchEvent(click);
		});
		expect(onOpenImage).toHaveBeenCalledWith({ src: URL_ZH, alt: "本版介绍" });
		expect(click.defaultPrevented).toBe(true);
	});

	it("is not clickable when the host offers no lightbox", () => {
		const container = mount(`![本版介绍](${URL_ZH})`);
		expect(container.querySelector("button")).toBeNull();
	});
});
