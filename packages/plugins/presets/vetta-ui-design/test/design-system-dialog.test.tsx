import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** 假文件系统：记下每份设计稿当前套用的风格。 */
const fs = vi.hoisted(() => ({ applied: {} as Record<string, string> }));

vi.mock("@vetta-org/plugin-sdk", () => ({
	useTranslation: () => ({ t: (key: string) => key, locale: "zh" }),
}));
vi.mock("../src/plugin-context", () => ({
	getPluginCtx: () => ({ fs, i18n: { locale: "zh" } }),
	notify: vi.fn(),
}));
vi.mock("../src/design-systems/apply", () => ({
	applyDesignSystem: async (target: typeof fs, vetdPath: string, systemId: string) => {
		target.applied[vetdPath] = systemId;
		return { mode: "direct", frames: [] };
	},
	buildRestylePrompt: vi.fn(),
	designMdExists: async () => true,
	hasBackup: async () => false,
	readAppliedSystemId: async () => null,
	restoreBackup: vi.fn(),
}));

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DesignSystemDialog } from "../src/canvas/DesignSystemDialog";
import { resetDesignSystems, setDesignSystems } from "../src/design-systems/registry";
import type { DesignSession } from "../src/vetd/design-session";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

/** 像画布那样持有舞台的开关；指针事件漏到画布上会记进 data-pressed。 */
function Canvas({ session }: { readonly session: DesignSession }) {
	const [open, setOpen] = useState(true);
	const [pressed, setPressed] = useState(false);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: stands in for the canvas root
		<div data-canvas="" data-pressed={pressed} onPointerDown={() => setPressed(true)}>
			<DesignSystemDialog session={session} open={open} onClose={() => setOpen(false)} />
		</div>
	);
}

beforeEach(async () => {
	fs.applied = {};
	host = document.createElement("div");
	document.body.appendChild(host);
	root = createRoot(host);
	setDesignSystems([
		{
			id: "a",
			name: "A",
			category: "dev",
			vibe: "dark",
			blurb: "",
			resources: [],
			themeCss: "",
			designMd: "# a",
		},
	]);
	const session = {
		dirPath: "/w",
		vetdPath: "/w/a.vetd",
		manifest: { frames: [{ id: "f1" }] },
	} as unknown as DesignSession;
	await act(async () => {
		root.render(<Canvas session={session} />);
	});
	await click(find(".grid > button"));
	await click(buttonIn("[data-slot=dialog-stage]", "ds.apply.named"));
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
	document.body.innerHTML = "";
	resetDesignSystems();
});

function find(selector: string): HTMLElement {
	const element = document.body.querySelector<HTMLElement>(selector);
	if (!element) throw new Error(`missing element: ${selector}`);
	return element;
}

function buttonIn(scope: string, text: string): HTMLElement {
	const element = [...find(scope).querySelectorAll("button")].find((button) => button.textContent === text);
	if (!element) throw new Error(`missing button: ${text}`);
	return element;
}

/** 顺着祖先找最近一次声明的 pointer-events：none 就是真实浏览器里点不到。 */
function clickable(element: HTMLElement): boolean {
	for (let node: HTMLElement | null = element; node; node = node.parentElement) {
		if (node.style.pointerEvents) return node.style.pointerEvents !== "none";
	}
	return true;
}

async function click(element: HTMLElement): Promise<void> {
	await act(async () => {
		// Radix 在下一个任务里才挂 pointerdown 监听。
		await new Promise((resolve) => setTimeout(resolve, 0));
		element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
		element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
	});
}

it("舞台锁住 body 指针事件时，确认框的按钮仍能点，点了就应用", async () => {
	expect(document.body.style.pointerEvents).toBe("none");
	const confirm = buttonIn("[role=alertdialog]", "ds.confirm.apply");
	expect(clickable(confirm)).toBe(true);

	await click(confirm);

	expect(fs.applied).toEqual({ "/w/a.vetd": "a" });
	expect(find("[data-canvas]").dataset.pressed).toBe("false");
});

it("取消只关确认框，舞台留着", async () => {
	await click(buttonIn("[role=alertdialog]", "ds.confirm.cancel"));

	expect(document.body.querySelector("[role=alertdialog]")).toBeNull();
	expect(document.body.querySelector("[data-slot=dialog-stage]")).not.toBeNull();
	expect(fs.applied).toEqual({});
});

it("Esc 一次只关最上面的确认框", async () => {
	await act(async () => {
		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
	});

	expect(document.body.querySelector("[role=alertdialog]")).toBeNull();
	expect(document.body.querySelector("[data-slot=dialog-stage]")).not.toBeNull();
});
