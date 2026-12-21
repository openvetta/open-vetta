// @vitest-environment jsdom

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { HeaderActionBarItem, HeaderActionBarLabels } from "@vetta-org/theme-ui/chat";
import { HeaderActionBarView } from "@vetta-org/theme-ui/chat";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const labels: HeaderActionBarLabels = {
	customize: "自定义顶栏",
	moveToTop: "放到顶栏",
	topFull: "顶栏已满",
	moveToTray: "收纳",
	adjust: "调整",
	done: "完成",
	more: "更多操作",
};

/** 插件顶栏动作（如 Git）声明的气泡：里面有输入框，也有收起气泡的入口。 */
function popoverAction(key: string, title: string, size: "sm" | "md" | "lg" = "md"): HeaderActionBarItem {
	return {
		key,
		title,
		icon: <span aria-hidden="true">{title}</span>,
		behavior: {
			type: "popover",
			size,
			host: "popover",
			render: ({ close }) => (
				<div>
					<textarea aria-label="提交说明" />
					<button type="button" onClick={close}>
						打开面板
					</button>
				</div>
			),
		},
	};
}

function renderBar(top: readonly HeaderActionBarItem[], tray: readonly HeaderActionBarItem[] = []): void {
	render(
		<HeaderActionBarView
			crowded={false}
			top={top}
			tray={tray}
			maxTop={7}
			labels={labels}
			onMove={() => undefined}
			pinned={<button type="button">活动面板</button>}
		/>,
	);
}

const bubble = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-slot="popover-bubble"]');

describe("顶栏插件动作的气泡", () => {
	// 气泡按自身尺寸画尖角与描边，jsdom 没有 ResizeObserver。
	beforeEach(() => {
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe(): void {}
				unobserve(): void {}
				disconnect(): void {}
			},
		);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("点顶栏按钮从下方弹出带尖角的气泡，能在里面输入，点内容里的入口后收起", async () => {
		const user = userEvent.setup();
		renderBar([popoverAction("git:status", "Git")]);

		await user.click(screen.getByRole("button", { name: "Git" }));
		expect(bubble()?.dataset.side).toBe("bottom");
		expect(bubble()?.querySelector('[data-slot="bubble-arrow"]')).not.toBeNull();
		expect(document.querySelector('[data-slot="popover-content"]')).toBeNull();

		// 气泡是点击浮层而不是悬停提示：在里面打字不会把它关掉。
		await user.type(screen.getByRole("textbox", { name: "提交说明" }), "fix: typo");
		expect(screen.getByRole("textbox", { name: "提交说明" })).toHaveProperty("value", "fix: typo");
		expect(bubble()).not.toBeNull();

		await user.click(screen.getByRole("button", { name: "打开面板" }));
		await waitFor(() => expect(bubble()).toBeNull());
	});

	it("收纳托盘里的图标用同一个气泡，并带上声明的宽度档位", async () => {
		const user = userEvent.setup();
		renderBar([], [popoverAction("git:status", "Git", "lg")]);

		await user.click(screen.getByRole("button", { name: "自定义顶栏" }));
		await user.click(screen.getByRole("button", { name: "Git" }));

		expect(bubble()?.dataset.side).toBe("bottom");
		expect(bubble()?.className).toContain("max-w-[min(92vw,32rem)]");
		expect(screen.getByRole("textbox", { name: "提交说明" })).toBeTruthy();
	});
});
