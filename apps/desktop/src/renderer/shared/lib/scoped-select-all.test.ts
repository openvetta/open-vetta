// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isMac } from "./platform";
import { installScopedSelectAll } from "./scoped-select-all";

// jsdom 不按继承计算 user-select（Chromium 会），夹具把被点到的元素的计算值直接写在它身上。
const FIXTURE = `
	<nav id="sidebar"><span id="sidebar-label" style="user-select: none">Projects</span></nav>
	<article id="message" style="user-select: text">
		<p>first <strong id="strong">paragraph</strong></p>
		<pre id="code">const a = 1;</pre>
		<button id="copy" style="user-select: none">Copy</button>
	</article>
	<article id="other" style="user-select: text"><p id="other-text">other message</p></article>
	<input id="field" value="draft" />
	<input id="checkbox" type="checkbox" />
`;

let uninstall: () => void;

beforeEach(() => {
	document.body.style.userSelect = "none";
	document.body.innerHTML = FIXTURE;
	uninstall = installScopedSelectAll(document);
});

afterEach(() => {
	uninstall();
	document.getSelection()?.removeAllRanges();
	document.body.innerHTML = "";
});

function byId(id: string): HTMLElement {
	const element = document.getElementById(id);
	if (!element) throw new Error(`missing #${id}`);
	return element;
}

function click(id: string): void {
	byId(id).dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
}

function pressSelectAll(init: KeyboardEventInit = {}): KeyboardEvent {
	const event = new KeyboardEvent("keydown", {
		key: "a",
		bubbles: true,
		cancelable: true,
		...(isMac ? { metaKey: true } : { ctrlKey: true }),
		...init,
	});
	(document.activeElement ?? document.body).dispatchEvent(event);
	return event;
}

function selectedText(): string {
	return document.getSelection()?.toString() ?? "";
}

describe("installScopedSelectAll", () => {
	it("selects only the content block the user last clicked", () => {
		click("strong");
		const event = pressSelectAll();

		expect(event.defaultPrevented).toBe(true);
		expect(selectedText()).toContain("first paragraph");
		expect(selectedText()).toContain("const a = 1;");
		expect(selectedText()).not.toContain("other message");
		expect(selectedText()).not.toContain("Projects");
	});

	it("selects nothing after a click on interface chrome", () => {
		click("sidebar-label");
		const event = pressSelectAll();

		expect(event.defaultPrevented).toBe(true);
		expect(selectedText()).toBe("");
	});

	it("selects nothing after a click on a button inside content", () => {
		click("copy");
		pressSelectAll();

		expect(selectedText()).toBe("");
	});

	it("leaves select-all to a focused text field", () => {
		byId("field").focus();
		click("field");
		const event = pressSelectAll();

		expect(event.defaultPrevented).toBe(false);
	});

	it("does not fall back to page select-all from a focused checkbox", () => {
		byId("checkbox").focus();
		click("other-text");
		const event = pressSelectAll();

		expect(event.defaultPrevented).toBe(true);
		expect(selectedText()).toBe("other message");
	});

	it("leaves the shortcut alone when a component already handled it", () => {
		click("strong");
		const event = new KeyboardEvent("keydown", {
			key: "a",
			bubbles: true,
			cancelable: true,
			...(isMac ? { metaKey: true } : { ctrlKey: true }),
		});
		byId("strong").addEventListener("keydown", (handled) => handled.preventDefault(), { once: true });
		byId("strong").dispatchEvent(event);

		expect(selectedText()).toBe("");
	});

	it("ignores other shortcuts", () => {
		click("strong");
		const event = pressSelectAll({ shiftKey: true });

		expect(event.defaultPrevented).toBe(false);
		expect(selectedText()).toBe("");
	});
});
