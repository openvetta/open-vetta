// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ButtonGroup } from "./button-group";
import { SessionTopGroup, SessionTopItem } from "./session-top-item";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
	document.body.replaceChildren();
});

async function mount(node: React.ReactNode): Promise<void> {
	const app = document.createElement("div");
	document.body.append(app);
	await act(async () => {
		createRoot(app).render(node);
	});
}

describe("SessionTopItem", () => {
	test("standalone: wraps itself in a single-button group", async () => {
		const onClick = vi.fn();
		await mount(<SessionTopItem title="run" onClick={onClick} />);
		expect(document.querySelectorAll("[data-slot=button-group]")).toHaveLength(1);
		await act(async () => document.querySelector<HTMLButtonElement>("[data-slot=button-group-item]")?.click());
		expect(onClick).toHaveBeenCalledOnce();
	});

	test("inside a group: does not add a second capsule", async () => {
		await mount(
			<SessionTopGroup>
				<SessionTopItem title="a" />
				<SessionTopItem title="b" />
			</SessionTopGroup>,
		);
		expect(document.querySelectorAll("[data-slot=button-group]")).toHaveLength(1);
		expect(document.querySelectorAll("[data-slot=button-group-item]")).toHaveLength(2);
	});

	test("also fine inside a plain ButtonGroup", async () => {
		await mount(
			<ButtonGroup>
				<SessionTopItem title="a" />
			</ButtonGroup>,
		);
		expect(document.querySelectorAll("[data-slot=button-group]")).toHaveLength(1);
	});

	test("popover mode: renders custom content in a tooltip-style bubble with a close handle", async () => {
		const onOpenChange = vi.fn();
		await mount(
			<SessionTopItem
				title="more"
				open
				onOpenChange={onOpenChange}
				popoverSize="lg"
				popoverClassName="p-0"
				popoverContent={({ close }) => (
					<button type="button" data-testid="inner" onClick={close}>
						inner
					</button>
				)}
			/>,
		);
		const inner = document.querySelector<HTMLButtonElement>("[data-testid=inner]");
		expect(inner).not.toBeNull();
		// 与 Tooltip 同一套气泡（带指向按钮的尖角），从按钮下方弹出，不再是无尖角的面板。
		const bubble = document.querySelector<HTMLElement>("[data-slot=popover-bubble]");
		expect(document.querySelector("[data-slot=popover-content]")).toBeNull();
		expect(bubble?.dataset.side).toBe("bottom");
		expect(bubble?.querySelector("[data-slot=bubble-arrow]")).not.toBeNull();
		expect(bubble?.className).toContain("max-w-[min(92vw,32rem)]");
		// 底色不透明：深色玻璃按 100% 混色，底下的会话内容不透上来。
		const surface = bubble?.querySelector<HTMLElement>("[data-slot=bubble-surface]");
		expect(surface?.style.getPropertyValue("--bubble-surface-mix")).toBe("100%");
		// 滚动和内边距在内层：外壳要留给尖角与描边；popoverClassName 改的是这一层。
		const body = bubble?.querySelector<HTMLElement>("[data-slot=session-top-popover-body]");
		expect(body?.contains(inner)).toBe(true);
		expect(body?.classList.contains("overflow-auto")).toBe(true);
		expect(body?.classList.contains("p-0")).toBe(true);
		expect(body?.classList.contains("p-2.5")).toBe(false);
		await act(async () => inner?.click());
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	test("shape square applies to the standalone capsule", async () => {
		await mount(<SessionTopItem title="a" shape="square" />);
		expect(document.querySelector("[data-slot=button-group]")?.className).toContain("rounded-xl");
	});
});
