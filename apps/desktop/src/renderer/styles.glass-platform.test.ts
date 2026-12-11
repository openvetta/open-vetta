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
	// 按钮组自带的半透明底（Tailwind 工具类，这里没加载），用来确认平台规则真的把它盖掉了。
	style.textContent = `[data-slot="button-group"] { background-color: rgb(1, 2, 3); }\n${glassPlatformRules()}`;
	document.head.append(style);
	document.documentElement.dataset.platform = platform;
	document.documentElement.dataset.mode = "dark";
	document.body.innerHTML = `
		<div data-slot="${slot}" data-variant="glass">
			<svg data-slot="bubble-shadow"></svg>
			<span data-slot="bubble-surface"></span>
			<svg data-slot="bubble-sheen"></svg>
		</div>
		<div data-slot="button-group" data-variant="glass"></div>
		<div data-slot="button-group" data-variant="glass" data-sidebar-group="true" data-testid="sidebar-group"></div>`;
	return document.body;
}

function computed(root: HTMLElement, slot: string): CSSStyleDeclaration {
	const element = root.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
	if (!element) throw new Error(`missing ${slot}`);
	return getComputedStyle(element);
}

function sidebarGroup(root: HTMLElement): HTMLElement {
	const element = root.querySelector<HTMLElement>('[data-testid="sidebar-group"]');
	if (!element) throw new Error("missing sidebar group");
	return element;
}

afterEach(() => {
	document.head.innerHTML = "";
	document.body.innerHTML = "";
});

describe("glass is only drawn on macOS", () => {
	for (const platform of ["windows", "linux"] as const) {
		for (const slot of ["tooltip", "popover-bubble"] as const) {
			it(`${slot} on ${platform} drops shadow and sheen and uses a solid surface`, () => {
				const root = mount(platform, slot);
				expect(computed(root, "bubble-shadow").display).toBe("none");
				expect(computed(root, "bubble-sheen").display).toBe("none");
				expect(computed(root, "bubble-surface").backgroundColor).toBe("var(--popover)");
			});
		}

		it(`button group on ${platform} drops blur and dark shadow`, () => {
			const root = mount(platform, "tooltip");
			expect(computed(root, "button-group").boxShadow).toBe("none");
		});

		it(`sidebar button group on ${platform} is ghost: no container fill`, () => {
			const root = mount(platform, "tooltip");
			expect(getComputedStyle(sidebarGroup(root)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
		});
	}

	it("macOS keeps the glass layers", () => {
		const root = mount("mac", "tooltip");
		expect(computed(root, "bubble-shadow").display).not.toBe("none");
		expect(computed(root, "bubble-sheen").display).not.toBe("none");
		expect(computed(root, "button-group").boxShadow).not.toBe("none");
		expect(getComputedStyle(sidebarGroup(root)).backgroundColor).toBe("rgb(1, 2, 3)");
	});
});
