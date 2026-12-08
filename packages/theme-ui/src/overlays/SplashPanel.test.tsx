// @vitest-environment jsdom

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SplashPanel } from "./SplashPanel";

function Harness() {
	const [open, setOpen] = useState(false);
	return (
		<div>
			<button type="button" data-testid="background">
				背景操作
			</button>
			<button type="button" data-testid="trigger" onClick={() => setOpen(true)}>
				打开面板
			</button>
			<SplashPanel open={open} onClose={() => setOpen(false)} label="测试面板">
				<div>
					<input aria-label="输入框" />
					<button type="button" data-testid="close" onClick={() => setOpen(false)}>
						关闭面板
					</button>
				</div>
			</SplashPanel>
		</div>
	);
}

describe("SplashPanel · 模态焦点锁定与恢复", () => {
	let root: Root;
	let host: HTMLDivElement;

	beforeEach(() => {
		(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
		host = document.createElement("div");
		document.body.append(host);
		root = createRoot(host);
	});

	afterEach(() => {
		act(() => root.unmount());
		host.remove();
	});

	it("将 Tab / Shift+Tab 限制在对话框内，并在关闭后恢复焦点至触发按钮", () => {
		act(() => root.render(<Harness />));

		const trigger = host.querySelector<HTMLButtonElement>('[data-testid="trigger"]');
		expect(trigger).not.toBeNull();
		act(() => {
			trigger?.focus();
			trigger?.click();
		});

		const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
		const input = dialog?.querySelector<HTMLInputElement>('input[aria-label="输入框"]');
		const closeButton = dialog?.querySelector<HTMLButtonElement>('[data-testid="close"]');
		expect(dialog).not.toBeNull();
		expect(input).not.toBeNull();
		expect(closeButton).not.toBeNull();

		act(() => input?.focus());
		const shiftTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
		act(() => {
			input?.dispatchEvent(shiftTab);
		});
		expect(shiftTab.defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(closeButton);

		const forwardTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
		act(() => {
			closeButton?.dispatchEvent(forwardTab);
		});
		expect(forwardTab.defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(input);

		act(() => closeButton?.click());
		expect(document.activeElement).toBe(trigger);
	});

	it("当捕获阶段已 preventDefault 消费 Shift+Tab 时（如会话管理切换标签）保留搜索框焦点", () => {
		act(() => root.render(<Harness />));

		const trigger = host.querySelector<HTMLButtonElement>('[data-testid="trigger"]');
		act(() => {
			trigger?.focus();
			trigger?.click();
		});

		const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
		const input = dialog?.querySelector<HTMLInputElement>('input[aria-label="输入框"]');
		expect(input).not.toBeNull();
		act(() => input?.focus());

		const consumeShiftTab = (event: KeyboardEvent) => {
			if (event.key === "Tab" && event.shiftKey) event.preventDefault();
		};
		window.addEventListener("keydown", consumeShiftTab, true);
		try {
			const shiftTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
			act(() => {
				input?.dispatchEvent(shiftTab);
			});
			expect(shiftTab.defaultPrevented).toBe(true);
			expect(document.activeElement).toBe(input);
		} finally {
			window.removeEventListener("keydown", consumeShiftTab, true);
		}
	});

	it("排除位于 hidden 祖先容器内的控件，最后一个可见控件按 Tab 时正确回绕到首项", () => {
		act(() =>
			root.render(
				<SplashPanel open={true} onClose={() => undefined} label="含隐藏区域的面板">
					<div>
						<input aria-label="可见输入框" />
						<div hidden>
							<button type="button">隐藏按钮</button>
						</div>
					</div>
				</SplashPanel>,
			),
		);

		const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
		const input = dialog?.querySelector<HTMLInputElement>('input[aria-label="可见输入框"]');
		expect(input).not.toBeNull();
		act(() => input?.focus());

		const forwardTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
		act(() => {
			input?.dispatchEvent(forwardTab);
		});
		expect(forwardTab.defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(input);
	});
});
