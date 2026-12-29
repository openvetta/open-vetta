// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const stylesCss = readFileSync(join(import.meta.dirname, "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** jsdom 不解析 mask-image / backdrop-filter，直接取规则的选择器来判断命中了谁。 */
function selectorsOf(declaration: string): string {
	const selectors = [...stylesCss.matchAll(/([^{}]*data-window-resizing[^{}]*)\{([^}]*)\}/g)]
		.filter(([, , body]) => body?.includes(declaration))
		.map(([, selector]) => selector?.trim());
	expect(selectors).toHaveLength(1);
	return selectors[0] ?? "";
}

function mount(platform: "mac" | "windows"): (id: string) => HTMLElement {
	const root = document.documentElement;
	root.dataset.platform = platform;
	root.setAttribute("data-window-resizing", "");
	document.body.innerHTML = `
		<div id="sidebar-list" data-scroll-fade="" data-sidebar-selection-scroll="true"></div>
		<div id="other-list" data-scroll-fade=""></div>
		<button id="glass-button" data-slot="glass-button" class="backdrop-blur-md"></button>
		<main data-header-overlay="true"><div id="titlebar-fill" data-chat-titlebar-fill=""></div></main>
		<div id="feed" class="message-feed-fade"></div>
		<div id="other-glass" class="backdrop-blur-md"></div>`;
	return (id) => {
		const element = document.getElementById(id);
		if (!element) throw new Error(`missing ${id}`);
		return element;
	};
}

afterEach(() => {
	document.body.innerHTML = "";
	document.documentElement.removeAttribute("data-window-resizing");
	delete document.documentElement.dataset.platform;
});

describe("拖拽窗口外框期间的降载", () => {
	it("macOS 的侧边栏列表保留渐隐、玻璃按钮保留模糊，其余照常关掉", () => {
		const get = mount("mac");
		const mask = selectorsOf("mask-image: none");
		const blur = selectorsOf("backdrop-filter: none");
		expect(get("sidebar-list").matches(mask)).toBe(false);
		expect(get("glass-button").matches(blur)).toBe(false);
		expect(get("other-list").matches(mask)).toBe(true);
		expect(get("other-glass").matches(blur)).toBe(true);
	});

	it("其余平台列表不在按钮后面，仍关掉侧边栏的渐隐", () => {
		const get = mount("windows");
		expect(get("sidebar-list").matches(selectorsOf("mask-image: none"))).toBe(true);
	});
});

describe("拖动期间消息流的渐隐换成实心顶栏", () => {
	const matching = (declaration: string, element: HTMLElement): boolean =>
		[...stylesCss.matchAll(/([^{}]+)\{([^}]*)\}/g)].some(
			([, selector = "", body = ""]) =>
				/\[data-(window-)?resizing\]/.test(selector) &&
				body.includes(declaration) &&
				element.matches(selector.trim()),
		);

	for (const attribute of ["data-resizing", "data-window-resizing"]) {
		it(`macOS 上 ${attribute} 期间关掉渐隐并垫上实心底，结束后都恢复`, () => {
			const get = mount("mac");
			const root = document.documentElement;
			root.removeAttribute("data-window-resizing");
			expect(matching("mask-image: none", get("feed"))).toBe(false);
			expect(matching("display: block", get("titlebar-fill"))).toBe(false);
			root.setAttribute(attribute, "pinned");
			expect(matching("mask-image: none", get("feed"))).toBe(true);
			expect(matching("display: block", get("titlebar-fill"))).toBe(true);
			root.removeAttribute(attribute);
		});
	}
});
