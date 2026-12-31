// @vitest-environment jsdom

import { act, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { describe, expect, it, vi } from "vitest";

const shiki = vi.hoisted(() => {
	const codeToHtml = vi.fn(async () => "<pre>highlighted</pre>");
	return {
		codeToHtml,
		createHighlighter: vi.fn(async () => ({
			loadLanguage: vi.fn(async () => undefined),
			codeToHtml,
			dispose: vi.fn(),
		})),
	};
});
vi.mock("shiki", () => shiki);
vi.mock("../../activity-panel/components/previews/MarkdownPreview", () => ({
	MarkdownPreview: ({ content }: { content: string }) => <div data-testid="markdown">{content.length}</div>,
}));

import { RENDERED_PREVIEW_SIZE_LIMIT, TextPreviewRenderer } from "./TextPreviewRenderer";

function renderPreview(props: Parameters<typeof TextPreviewRenderer>[0]) {
	return render(
		<Provider store={createStore()}>
			<TextPreviewRenderer {...props} />
		</Provider>,
	);
}

const huge = "const value = 1;\n".repeat(Math.ceil((RENDERED_PREVIEW_SIZE_LIMIT + 1) / 17));

describe("TextPreviewRenderer", () => {
	it("shows huge sources in the virtualized editor instead of highlighting them whole", async () => {
		const { container } = renderPreview({ content: huge, extension: "ts" });
		expect(container.querySelector(".cm-editor")).not.toBeNull();
		await act(async () => {});
		expect(screen.queryByText("highlighted")).toBeNull();
	});

	it("highlights small sources", async () => {
		renderPreview({ content: "const a = 1;", extension: "ts" });
		expect(await screen.findByText("highlighted")).toBeTruthy();
	});

	it("shows huge Markdown as source unless the user asked for the rendered view", () => {
		const content = `# Title\n${"text ".repeat(RENDERED_PREVIEW_SIZE_LIMIT / 5)}`;
		const source = renderPreview({ content, extension: "md" });
		expect(source.queryByTestId("markdown")).toBeNull();
		expect(source.container.querySelector(".cm-editor")).not.toBeNull();
		source.unmount();

		const rendered = renderPreview({ content, extension: "md", renderLargeDocuments: true });
		expect(rendered.getByTestId("markdown")).toBeTruthy();
	});

	it.each([
		["a rendered document", "# Title", "md", ".text-preview-content"],
		["a huge source", huge, "ts", ".cm-scroller"],
	])("shows the shared scrollbar for %s and thickens it near the pointer", (_name, content, extension, selector) => {
		const { container, unmount } = renderPreview({ content, extension });
		const scroller = container.querySelector<HTMLElement>(selector);
		if (!scroller) throw new Error("no scroll container");
		expect(scroller.matches(".presence-scrollbar-reveal, .presence-scrollbar-host .presence-scrollbar")).toBe(true);
		vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 400));
		const moveTo = (clientX: number) =>
			scroller.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX, clientY: 50 }));
		moveTo(295);
		expect(scroller.dataset.scrollbar).toBe("active");
		moveTo(100);
		expect(scroller.dataset.scrollbar).toBeUndefined();
		unmount();
	});
});
