// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const stylesCss = readFileSync(join(import.meta.dirname, "styles.css"), "utf8");

/** 只取不在 @layer 里、按平台改玻璃外观的那几条规则：整份样式里的 Tailwind 指令 jsdom 解析不了。 */
function glassPlatformRules(): string {
	const rules = stylesCss.match(/:root:not\(\[data-platform="mac"\]\)[^{]*\{[^}]*\}/g) ?? [];
	expect(rules.length, "missing platform glass rules").toBeGreaterThan(0);
	return rules.join("\n");
}

function mount(platform: "mac" | "windows" | "linux", slot: "tooltip" | "popover-bubble"): HTMLElement {
	const style = document.createElement("style");
	// 组件自带的 Tailwind 工具类这里没加载，用两条基线代替，确认平台规则真的把它们盖掉了：
	// 按钮组的半透明底，和气泡细边在深色下的 dark:hidden。
	const baseline = `[data-slot="button-group"] { background-color: rgb(1, 2, 3); }
		[data-slot="glass-button"] { background-color: rgb(1, 2, 3); box-shadow: 0 1px 2px rgb(9, 9, 9); }
		[data-quick-scroll], [data-message-feed-floating] { border: 1px solid rgb(3, 2, 1); }
		[data-slot="bubble-hairline"] { display: none; }
		[data-slot="bubble-hairline"] > path { stroke: rgb(0, 0, 0); }
		[data-slot="splash-panel"] { background-color: rgb(4, 5, 6); }
		[data-slot^="dropdown-menu"] { background-color: rgb(7, 8, 9); }`;
	style.textContent = `${baseline}\n${glassPlatformRules()}`;
	document.head.append(style);
	document.documentElement.dataset.platform = platform;
	document.documentElement.dataset.mode = "dark";
	document.body.innerHTML = `
		<div data-slot="${slot}" data-variant="glass">
			<svg data-slot="bubble-shadow"></svg>
			<span data-slot="bubble-surface"></span>
			<svg data-slot="bubble-sheen"></svg>
			<svg data-slot="bubble-hairline"><clipPath><path></path></clipPath><path data-testid="hairline-stroke"></path></svg>
		</div>
		<div data-slot="button-group" data-variant="glass"></div>
		<button data-slot="glass-button" data-variant="glass"></button>
		<button data-slot="glass-button" data-variant="glass" data-quick-scroll="" data-testid="quick-scroll"></button>
		<button data-slot="glass-button" data-variant="glass" data-message-feed-floating="" data-testid="feed-floating"></button>
		<div data-slot="splash-overlay"><div data-slot="splash-panel"></div></div>
		<div data-slot="button-group" data-variant="glass" data-splash-floating="" data-testid="splash-floating"></div>
		<div data-slot="dropdown-menu-content" data-variant="glass"></div>
		<div data-slot="dropdown-menu-sub-content" data-variant="glass"></div>
		<div class="overlay-backdrop" data-testid="overlay-backdrop"></div>
		<div data-slot="stage-dialog-overlay"></div>
		<div class="frosted-surface" data-testid="frosted-class"></div>
		<div data-slot="frosted-surface"></div>
		<div data-chat-doodle="" data-testid="doodle"></div>
		<div class="sidebar-dock"><div class="sidebar-top-bar" data-testid="sidebar-top-bar"></div></div>
		<div data-slot="button-group" data-variant="glass" data-chrome-group="true" data-testid="chrome-group"></div>
		<span data-settings-header-action="" class="contents"><div data-slot="button-group" data-variant="glass" data-testid="settings-action"></div></span>`;
	return document.body;
}

function computed(root: HTMLElement, slot: string): CSSStyleDeclaration {
	const element = root.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
	if (!element) throw new Error(`missing ${slot}`);
	return getComputedStyle(element);
}

function chromeGroup(root: HTMLElement): HTMLElement {
	const element = root.querySelector<HTMLElement>('[data-testid="chrome-group"]');
	if (!element) throw new Error("missing chrome group");
	return element;
}

function hairlineStroke(root: HTMLElement): string {
	const path = root.querySelector<SVGPathElement>('[data-testid="hairline-stroke"]');
	if (!path) throw new Error("missing hairline stroke");
	return getComputedStyle(path).stroke;
}

afterEach(() => {
	document.head.innerHTML = "";
	document.body.innerHTML = "";
});

describe("glass is only drawn on macOS", () => {
	for (const platform of ["windows", "linux"] as const) {
		for (const slot of ["tooltip", "popover-bubble"] as const) {
			it(`${slot} on ${platform} keeps its shadow, drops the sheen, and gets a light hairline in dark mode`, () => {
				const root = mount(platform, slot);
				expect(computed(root, "bubble-shadow").display).not.toBe("none");
				expect(computed(root, "bubble-sheen").display).toBe("none");
				expect(computed(root, "bubble-surface").backgroundColor).toBe("var(--popover)");
				expect(computed(root, "bubble-hairline").display).toBe("block");
				expect(hairlineStroke(root)).toBe("rgb(255 255 255 / 0.1)");
			});
		}

		it(`button group on ${platform} drops blur and dark shadow`, () => {
			const root = mount(platform, "tooltip");
			expect(computed(root, "button-group").boxShadow).toBe("none");
			// 玻璃按钮同理，但半透明底要留着。
			expect(computed(root, "glass-button").boxShadow).toBe("none");
			expect(computed(root, "glass-button").backgroundColor).toBe("rgb(1, 2, 3)");
		});

		it(`buttons floating over text on ${platform} get a hairline in dark mode`, () => {
			const root = mount(platform, "tooltip");
			for (const id of ["quick-scroll", "feed-floating"]) {
				const button = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
				expect(button && getComputedStyle(button).borderTopColor).not.toBe("rgb(3, 2, 1)");
			}
		});

		it(`splash panel and its floating buttons on ${platform} use a solid popover fill, the overlay stays blurred`, () => {
			const root = mount(platform, "tooltip");
			expect(computed(root, "splash-panel").backgroundColor).toBe("var(--popover)");
			// 只去掉面板的玻璃，背后遮罩的模糊保留（jsdom 不解析 backdrop-filter，直接查规则）。
			expect(glassPlatformRules()).not.toContain("splash-overlay");
			const floating = root.querySelector<HTMLElement>('[data-testid="splash-floating"]');
			expect(floating && getComputedStyle(floating).backgroundColor).toContain("var(--popover)");
		});

		it(`dropdown menus on ${platform} are flat: solid fill and no highlight on items`, () => {
			const root = mount(platform, "tooltip");
			for (const slot of ["dropdown-menu-content", "dropdown-menu-sub-content"]) {
				const look = computed(root, slot);
				expect(look.backgroundColor).toBe("var(--popover)");
				expect(look.getPropertyValue("--menu-item-sheen")).toBe("none");
			}
		});

		it(`chat doodle on ${platform} hides only while a panel is being resized`, () => {
			const root = mount(platform, "tooltip");
			const doodle = root.querySelector<HTMLElement>('[data-testid="doodle"]');
			expect(doodle && getComputedStyle(doodle).visibility).toBe("visible");
			document.documentElement.setAttribute("data-resizing", "");
			expect(doodle && getComputedStyle(doodle).visibility).toBe("hidden");
			document.documentElement.removeAttribute("data-resizing");
		});

		it(`sidebar top bar on ${platform} sits 2px lower`, () => {
			const root = mount(platform, "tooltip");
			const bar = root.querySelector<HTMLElement>('[data-testid="sidebar-top-bar"]');
			expect(bar && getComputedStyle(bar).top).toBe("2px");
		});

		it(`chrome button group on ${platform} is ghost: no container fill`, () => {
			const root = mount(platform, "tooltip");
			expect(getComputedStyle(chromeGroup(root)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
		});

		it(`settings page header action group on ${platform} is ghost too`, () => {
			const root = mount(platform, "tooltip");
			const group = root.querySelector<HTMLElement>('[data-testid="settings-action"]');
			expect(group && getComputedStyle(group).backgroundColor).toBe("rgba(0, 0, 0, 0)");
		});

		it(`overlay backdrops, stage dialog overlay, and frosted surfaces on ${platform} disable backdrop-filter and use opaque fills`, () => {
			const root = mount(platform, "tooltip");
			const rules = glassPlatformRules();
			expect(rules).toContain(".overlay-backdrop");
			expect(rules).toContain('[data-slot="stage-dialog-overlay"]');
			expect(rules).toContain(".frosted-surface");
			expect(rules).toContain('[data-slot="frosted-surface"]');
			const frostedByClass = root.querySelector<HTMLElement>('[data-testid="frosted-class"]');
			expect(frostedByClass && getComputedStyle(frostedByClass).backgroundColor).toBe("var(--popover)");
			expect(computed(root, "frosted-surface").backgroundColor).toBe("var(--popover)");
			const overlay = root.querySelector<HTMLElement>('[data-testid="overlay-backdrop"]');
			expect(overlay && getComputedStyle(overlay).backgroundColor).toBe("rgba(0, 0, 0, 0.48)");
		});
	}

	it("macOS keeps the glass layers", () => {
		const root = mount("mac", "tooltip");
		const quickScroll = root.querySelector<HTMLElement>('[data-testid="quick-scroll"]');
		expect(quickScroll && getComputedStyle(quickScroll).borderTopColor).toBe("rgb(3, 2, 1)");
		expect(computed(root, "bubble-shadow").display).not.toBe("none");
		expect(computed(root, "bubble-sheen").display).not.toBe("none");
		expect(computed(root, "button-group").boxShadow).not.toBe("none");
		expect(computed(root, "glass-button").boxShadow).not.toBe("none");
		expect(getComputedStyle(chromeGroup(root)).backgroundColor).toBe("rgb(1, 2, 3)");
		const settingsAction = root.querySelector<HTMLElement>('[data-testid="settings-action"]');
		expect(settingsAction && getComputedStyle(settingsAction).backgroundColor).toBe("rgb(1, 2, 3)");
		expect(computed(root, "bubble-hairline").display).toBe("none");
		const bar = root.querySelector<HTMLElement>('[data-testid="sidebar-top-bar"]');
		expect(bar && getComputedStyle(bar).top).not.toBe("2px");
		expect(computed(root, "splash-panel").backgroundColor).toBe("rgb(4, 5, 6)");
		expect(computed(root, "dropdown-menu-content").backgroundColor).toBe("rgb(7, 8, 9)");
		document.documentElement.setAttribute("data-resizing", "");
		const doodle = root.querySelector<HTMLElement>('[data-testid="doodle"]');
		expect(doodle && getComputedStyle(doodle).visibility).toBe("visible");
		document.documentElement.removeAttribute("data-resizing");
		expect(hairlineStroke(root)).toBe("rgb(0, 0, 0)");
	});

	it("avoids universal *:hover / *:focus-within scrollbar rules in styles.css", () => {
		expect(stylesCss).not.toMatch(/\*:hover[^{]*\{[^}]*scrollbar-color/);
		expect(stylesCss).not.toMatch(/\*:focus-within[^{]*\{[^}]*scrollbar-color/);
		expect(stylesCss).not.toContain("*:hover::-webkit-scrollbar-thumb");
		expect(stylesCss).not.toContain("*:focus-within::-webkit-scrollbar-thumb");
	});
});
