// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Tooltip } from "./tooltip";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
});

async function mount(node: React.ReactNode): Promise<HTMLButtonElement> {
	const app = document.createElement("div");
	document.body.append(app);
	await act(async () => {
		createRoot(app).render(node);
	});
	const trigger = app.querySelector("button");
	if (!trigger) throw new Error("missing trigger");
	return trigger;
}

function pointer(type: string): PointerEvent {
	return new PointerEvent(type, { bubbles: true, pointerType: "mouse" });
}

async function hover(trigger: HTMLElement, wait = 500): Promise<void> {
	await act(async () => {
		trigger.dispatchEvent(pointer("pointerover"));
		trigger.dispatchEvent(pointer("pointerenter"));
		vi.advanceTimersByTime(wait);
	});
}

async function leave(trigger: HTMLElement): Promise<void> {
	await act(async () => {
		trigger.dispatchEvent(pointer("pointerout"));
		trigger.dispatchEvent(pointer("pointerleave"));
		vi.advanceTimersByTime(500);
	});
}

const tip = () => document.querySelector<HTMLElement>("[data-slot=tooltip]");
const surface = () => tip()?.querySelector<HTMLElement>("[data-slot=bubble-surface]") ?? null;

describe("Tooltip", () => {
	test("hovering past the delay shows the content above the trigger, drawn as one outline with its arrow", async () => {
		const trigger = await mount(
			<Tooltip content="Optimize prompt">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(trigger, 300);
		expect(tip()).toBeNull();
		await hover(trigger, 200);
		expect(tip()?.textContent).toBe("Optimize prompt");
		expect(tip()?.dataset.side).toBe("top");
		// 底与投影按同一条路径画，尖角是这条路径的一部分。
		const path = tip()?.querySelector("[data-slot=bubble-shadow] path")?.getAttribute("d");
		expect(path).toBeTruthy();
		expect(surface()?.style.clipPath).toContain(path ?? "");
		// 提示挂在 body 上，不是触发器的后代，免得被父级 overflow 裁掉。
		expect(trigger.contains(tip())).toBe(false);
	});

	test("takes the same look parameters as ButtonGroup, defaulting to a glass rounded rectangle", async () => {
		const trigger = await mount(
			<Tooltip content="hint">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(trigger);
		expect(tip()?.dataset.variant).toBe("glass");
		expect(tip()?.dataset.shape).toBe("square");
		// 默认不开背景模糊：省一层合成。
		expect(surface()?.className).not.toContain("backdrop-blur");
		// 浅色下玻璃退成扁平：实色底，投影只在深色显示；模糊即使开了也只挂在深色上。
		expect(surface()?.className.split(" ")).toContain("bg-popover");
		expect(surface()?.className).not.toContain("bg-white");
		expect(tip()?.querySelector("[data-slot=bubble-shadow]")?.getAttribute("class")).toContain("hidden dark:block");
		// 细边只在浅色出现，深色靠内阴影。
		expect(tip()?.querySelector("[data-slot=bubble-hairline]")?.getAttribute("class")).toContain("dark:hidden");
	});

	test("surfaceOpacity only overrides how much of the dark glass surface shows through", async () => {
		const trigger = await mount(
			<Tooltip content="hint" surfaceOpacity={0.95}>
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(trigger);
		expect(tip()?.dataset.variant).toBe("glass");
		expect(surface()?.style.getPropertyValue("--bubble-surface-mix")).toBe("95%");
		expect(surface()?.className).toContain("var(--bubble-surface-mix,82%)");
	});

	test("blur on adds the backdrop blur; flat has no shadow; ghost draws no surface at all", async () => {
		const glass = await mount(
			<Tooltip content="hint" blur shape="pill">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(glass);
		expect(surface()?.className).toContain("dark:backdrop-blur-sm");
		expect(surface()?.className.split(" ").some((name) => name.startsWith("backdrop-"))).toBe(false);
		expect(tip()?.dataset.shape).toBe("pill");
		await leave(glass);
		document.body.replaceChildren();

		const flat = await mount(
			<Tooltip content="hint" variant="flat">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(flat);
		expect(surface()?.className).toContain("bg-popover");
		expect(tip()?.querySelector("[data-slot=bubble-shadow]")).toBeNull();
		await leave(flat);
		document.body.replaceChildren();

		const ghost = await mount(
			<Tooltip content="hint" variant="ghost">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(ghost);
		expect(tip()?.textContent).toBe("hint");
		expect(surface()).toBeNull();
		expect(tip()?.querySelector("svg")).toBeNull();
	});

	test("pressing the trigger closes it, and it stays closed until the pointer leaves", async () => {
		const trigger = await mount(
			<Tooltip content="hint">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(trigger);
		expect(tip()).not.toBeNull();
		await act(async () => {
			trigger.dispatchEvent(pointer("pointerdown"));
			vi.advanceTimersByTime(500);
		});
		expect(tip()).toBeNull();
		await hover(trigger);
		expect(tip()).toBeNull();

		await leave(trigger);
		await hover(trigger);
		expect(tip()).not.toBeNull();
	});

	test("the pointer can move from the trigger into the bubble and it stays open there", async () => {
		const trigger = await mount(
			<Tooltip content="hint">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(trigger);
		const bubble = tip();
		if (!bubble) throw new Error("not open");
		await act(async () => {
			trigger.dispatchEvent(pointer("pointerout"));
			vi.advanceTimersByTime(100);
			bubble.dispatchEvent(pointer("pointerover"));
			vi.advanceTimersByTime(1000);
		});
		expect(tip()).not.toBeNull();

		// 离开气泡后才收起。
		await act(async () => {
			bubble.dispatchEvent(pointer("pointerout"));
			vi.advanceTimersByTime(500);
		});
		expect(tip()).toBeNull();
	});

	test("keyboard focus alone does not open it", async () => {
		const trigger = await mount(
			<Tooltip content="hint">
				<button type="button">t</button>
			</Tooltip>,
		);
		await act(async () => {
			trigger.focus();
			vi.advanceTimersByTime(500);
		});
		expect(tip()).toBeNull();
	});

	test("empty content renders only the trigger", async () => {
		const trigger = await mount(
			<Tooltip content="">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(trigger);
		expect(tip()).toBeNull();
		expect(trigger.hasAttribute("data-state")).toBe(false);
	});

	test("disabled keeps the trigger mounted but does not open, and closes an open hint", async () => {
		const app = document.createElement("div");
		document.body.append(app);
		const root = createRoot(app);
		const render = async (disabled: boolean) =>
			act(async () => {
				root.render(
					<Tooltip content="hint" disabled={disabled}>
						<button type="button">t</button>
					</Tooltip>,
				);
			});
		await render(false);
		const trigger = app.querySelector("button");
		if (!trigger) throw new Error("missing trigger");
		await hover(trigger);
		expect(tip()).not.toBeNull();

		await render(true);
		await act(async () => vi.advanceTimersByTime(500));
		expect(tip()).toBeNull();
		// 同一个节点：触发器没有因为禁用被重新挂载。
		expect(app.querySelector("button")).toBe(trigger);
		await hover(trigger);
		expect(tip()).toBeNull();
	});
});
