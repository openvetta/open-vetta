// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { MarkdownContent } from "@vetta-org/theme-ui/markdown";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const environment = {
	theme: "dark" as const,
	labels: { copy: "Copy code", copied: "Copied code" },
	getFileIconClass: () => "",
	onOpenFile: () => {},
	onOpenUrl: () => {},
};

describe("MarkdownContent 稳定块冻结", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe() {}
				disconnect() {}
			},
		);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("流式追加时已闭合围栏前的正文节点保持身份，只有尾块继续增长", () => {
		const prefix = "Hello frozen paragraph.\n\n```js\nconst a = 1;\n```\n\n";
		const view = render(
			<MarkdownContent {...environment} text={`${prefix}Beta`} isStreamingTail />,
		);
		act(() => {
			vi.advanceTimersByTime(4000);
		});
		const first = screen.getByText("Hello frozen paragraph.");
		view.rerender(
			<MarkdownContent {...environment} text={`${prefix}Beta continues now.`} isStreamingTail />,
		);
		act(() => {
			vi.advanceTimersByTime(4000);
		});
		expect(screen.getByText("Hello frozen paragraph.")).toBe(first);
		expect(screen.getByText(/Beta continues now/)).toBeTruthy();
	});

	it("流式结束后冻结块与尾块节点保持身份", () => {
		const prefix = "Hello frozen paragraph.\n\n```js\nconst a = 1;\n```\n\n";
		const text = `${prefix}Beta continues now.`;
		const view = render(<MarkdownContent {...environment} text={text} isStreamingTail />);
		act(() => {
			vi.advanceTimersByTime(4000);
		});
		const frozen = screen.getByText("Hello frozen paragraph.");
		const frozenCode = view.container.querySelector("pre, code");
		const tail = screen.getByText(/Beta continues now/);

		// 尾块翻为非流式的那一刻。
		view.rerender(<MarkdownContent {...environment} text={text} isStreamingTail={false} />);
		expect(screen.getByText("Hello frozen paragraph.")).toBe(frozen);
		expect(view.container.querySelector("pre, code")).toBe(frozenCode);
		expect(screen.getByText(/Beta continues now/)).toBe(tail);

		// 收尾后也不重挂载、不重排。
		act(() => {
			vi.advanceTimersByTime(4000);
		});
		expect(screen.getByText("Hello frozen paragraph.")).toBe(frozen);
		expect(view.container.querySelector("pre, code")).toBe(frozenCode);
		expect(screen.getByText(/Beta continues now/)).toBe(tail);
	});

	it("从未流式过的历史消息仍按单一文档渲染", () => {
		const text = "Hello.\n\n```js\nconst a = 1;\n```\n\nAfter";
		const view = render(<MarkdownContent {...environment} text={text} isStreamingTail={false} />);
		expect(screen.getByText("Hello.")).toBeTruthy();
		expect(screen.getByText("After")).toBeTruthy();
		expect(view.container.querySelector(".streaming-chunk")).toBeNull();
		expect(view.container.querySelector(".markdown-streaming-tail")).toBeNull();
	});
});
