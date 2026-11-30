// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MarkdownContent } from "@vetta-org/theme-ui/markdown";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

const labels = {
	copy: "Copy",
	copied: "Copied",
	urlLink: { open: "Open in Vetta", openAlternate: "Open in system browser", copy: "Copy link" },
};

function renderLink(text: string) {
	const onOpenUrl = vi.fn();
	render(
		<MarkdownContent
			theme="light"
			labels={labels}
			getFileIconClass={() => ""}
			onOpenFile={vi.fn()}
			onOpenUrl={onOpenUrl}
			text={text}
		/>,
	);
	return onOpenUrl;
}

describe("Markdown URL links", () => {
	it("opens with the default target on click and the other target on ⌘/Ctrl-click", () => {
		const onOpenUrl = renderLink("[Docs](https://example.test/docs)");
		const link = screen.getByRole("link", { name: "Docs" });
		fireEvent.click(link);
		expect(onOpenUrl).toHaveBeenLastCalledWith("https://example.test/docs");
		fireEvent.click(link, { metaKey: true });
		expect(onOpenUrl).toHaveBeenLastCalledWith("https://example.test/docs", { alternate: true });
		fireEvent.click(link, { ctrlKey: true });
		expect(onOpenUrl).toHaveBeenLastCalledWith("https://example.test/docs", { alternate: true });
	});

	it("offers both open targets and copying the link from the context menu", async () => {
		const writeText = vi.fn(async () => undefined);
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
		const onOpenUrl = renderLink("[Docs](https://example.test/docs)");
		const link = screen.getByRole("link", { name: "Docs" });

		fireEvent.contextMenu(link);
		fireEvent.click(await screen.findByText("Open in system browser"));
		expect(onOpenUrl).toHaveBeenLastCalledWith("https://example.test/docs", { alternate: true });

		fireEvent.contextMenu(link);
		fireEvent.click(await screen.findByText("Open in Vetta"));
		expect(onOpenUrl).toHaveBeenLastCalledWith("https://example.test/docs");

		fireEvent.contextMenu(link);
		fireEvent.click(await screen.findByText("Copy link"));
		expect(writeText).toHaveBeenCalledWith("https://example.test/docs");
	});

	it("hands mail links to the host instead of rendering them inert", () => {
		const onOpenUrl = renderLink("[Write to us](mailto:hi@example.test)");
		fireEvent.click(screen.getByRole("link", { name: "Write to us" }));
		expect(onOpenUrl).toHaveBeenCalledWith("mailto:hi@example.test");
	});
});
