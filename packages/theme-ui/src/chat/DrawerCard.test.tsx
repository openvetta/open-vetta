// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { DrawerCard, type DrawerTab } from "./DrawerCard";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TABS: DrawerTab[] = [
	{ id: "queue", label: "Queue", color: "bg-primary", content: <input aria-label="queue draft" /> },
	{ id: "permission", label: "Permission", color: "bg-amber-500", pulsing: true, content: <p>Allow network?</p> },
];

let root: Root | null = null;

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	document.body.innerHTML = "";
});

function renderDrawer(): HTMLElement {
	const host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
	act(() => root?.render(<DrawerCard tabs={TABS} />));
	return host;
}

function tab(host: HTMLElement, label: string): HTMLButtonElement {
	const button = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(label));
	if (!button) throw new Error(`tab ${label} not found`);
	return button;
}

function click(button: HTMLButtonElement): void {
	act(() => button.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}

function isReachable(element: Element): boolean {
	return element.closest("[inert]") === null && element.closest('[aria-hidden="true"]') === null;
}

describe("DrawerCard", () => {
	it("opens a tab's content on click and takes it out of reach again on the second click", () => {
		const host = renderDrawer();
		expect(host.querySelector("input")).toBeNull();

		click(tab(host, "Queue"));
		const input = host.querySelector("input");
		expect(input).not.toBeNull();
		expect(tab(host, "Queue").getAttribute("aria-expanded")).toBe("true");
		expect(isReachable(input as HTMLInputElement)).toBe(true);

		click(tab(host, "Queue"));
		expect(tab(host, "Queue").getAttribute("aria-expanded")).toBe("false");
		expect(isReachable(host.querySelector("input") as HTMLInputElement)).toBe(false);
	});

	// 收起不卸载正文：重开时用户在里面留下的状态（滚动位置、输入）还在，也不用重挂一整棵子树。
	it("keeps the content's state across collapse and reopen", () => {
		const host = renderDrawer();
		click(tab(host, "Queue"));
		const input = host.querySelector("input") as HTMLInputElement;
		input.value = "half-typed";

		click(tab(host, "Queue"));
		click(tab(host, "Queue"));

		expect(host.querySelector("input")).toBe(input);
		expect(input.value).toBe("half-typed");
		expect(isReachable(input)).toBe(true);
	});

	it("switches straight to another tab's content while open", () => {
		const host = renderDrawer();
		click(tab(host, "Queue"));
		click(tab(host, "Permission"));

		expect(host.textContent).toContain("Allow network?");
		expect(host.querySelector("input")).toBeNull();
		expect(tab(host, "Permission").getAttribute("aria-expanded")).toBe("true");
		expect(tab(host, "Queue").getAttribute("aria-expanded")).toBe("false");
	});
});
