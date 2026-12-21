/**
 * @vitest-environment jsdom
 */
import { LaunchTipsDialogView } from "@vetta-org/theme-ui/overlays";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("motion/react", () => {
	const motion = new Proxy(
		{},
		{
			get: () => ({
				children,
				initial: _initial,
				animate: _animate,
				exit: _exit,
				transition: _transition,
				...props
			}: { children?: ReactNode } & Record<string, unknown>) => <div {...props}>{children}</div>,
		},
	);
	return {
		AnimatePresence: ({ children }: { children: ReactNode }) => children,
		motion,
	};
});

afterEach(() => cleanup());

function renderView(overrides: Partial<Parameters<typeof LaunchTipsDialogView>[0]> = {}) {
	const calls = { back: 0, next: 0, skip: 0 };
	const props = {
		visible: true,
		title: "Launch tips",
		description: "A few changes in this version.",
		slides: [
			{ id: "a", content: <div>Slide A</div> },
			{ id: "b", content: <div>Slide B</div> },
		],
		index: 0,
		labels: { back: "Back", done: "Done", next: "Next", skip: "Skip" },
		onNext: () => {
			calls.next += 1;
		},
		onBack: () => {
			calls.back += 1;
		},
		onSkip: () => {
			calls.skip += 1;
		},
		...overrides,
	};
	render(<LaunchTipsDialogView {...props} />);
	return { calls };
}

describe("LaunchTipsDialogView", () => {
	it("左侧卡片显示当前一屏，右侧固定显示文案；点击遮罩不会关闭", () => {
		const { calls } = renderView();
		expect(screen.getByRole("dialog")).toBeTruthy();
		expect(screen.getByText("Slide A")).toBeTruthy();
		expect(screen.getByText("A few changes in this version.")).toBeTruthy();

		// 舞台不再渲染点击遮罩关闭用的全屏按钮。
		expect(document.querySelector('button[aria-hidden="true"]')).toBeNull();
		const overlay = document.querySelector('[data-slot="stage-dialog-overlay"]');
		expect(overlay).not.toBeNull();
		if (overlay) {
			fireEvent.pointerDown(overlay);
			fireEvent.click(overlay);
		}
		expect(screen.getByRole("dialog")).toBeTruthy();
		expect(calls.skip).toBe(0);
	});

	it("第一屏只有下一步和跳过，最后一屏显示完成与上一步", () => {
		const first = renderView();
		expect(screen.queryByTestId("launch-tips-back")).toBeNull();
		expect(screen.getByTestId("launch-tips-next").textContent).toBe("Next");
		fireEvent.click(screen.getByTestId("launch-tips-skip"));
		fireEvent.click(screen.getByTestId("launch-tips-next"));
		expect(first.calls.skip).toBe(1);
		expect(first.calls.next).toBe(1);
		cleanup();

		const last = renderView({ index: 1 });
		expect(screen.getByText("Slide B")).toBeTruthy();
		expect(screen.getByTestId("launch-tips-next").textContent).toBe("Done");
		fireEvent.click(screen.getByTestId("launch-tips-back"));
		expect(last.calls.back).toBe(1);
	});

	it("不可见时不渲染对话框", () => {
		renderView({ visible: false });
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
