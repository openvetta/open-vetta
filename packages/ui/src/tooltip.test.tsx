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

describe("Tooltip", () => {
	test("hovering past the delay shows the content above the trigger with a pointing arrow", async () => {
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
		expect(tip()?.querySelector("[data-slot=tooltip-arrow]")).not.toBeNull();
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
		expect(tip()?.className).toContain("backdrop-blur");
	});

	test("blur off drops the backdrop blur; ghost draws neither surface nor arrow", async () => {
		const glass = await mount(
			<Tooltip content="hint" blur={false} shape="pill">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(glass);
		expect(tip()?.className).not.toContain("backdrop-blur");
		expect(tip()?.className).toContain("rounded-full");
		await leave(glass);
		document.body.replaceChildren();

		const ghost = await mount(
			<Tooltip content="hint" variant="ghost">
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(ghost);
		expect(tip()?.className).not.toMatch(/\bbg-/);
		expect(tip()?.querySelector("[data-slot=tooltip-arrow]")).toBeNull();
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

	test("empty content or disabled renders only the trigger", async () => {
		const trigger = await mount(
			<Tooltip content="" disabled>
				<button type="button">t</button>
			</Tooltip>,
		);
		await hover(trigger);
		expect(tip()).toBeNull();
		expect(trigger.hasAttribute("data-state")).toBe(false);
	});
});
