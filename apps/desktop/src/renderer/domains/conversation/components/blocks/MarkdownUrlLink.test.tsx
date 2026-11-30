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

type OpenRequest = readonly [url: string, options?: { alternate?: boolean }];

/** 返回用户每次点开链接时宿主收到的请求，按顺序记录。 */
function renderLink(text: string): OpenRequest[] {
	const requests: OpenRequest[] = [];
	const onOpenUrl = (url: string, options?: { alternate?: boolean }) => {
		requests.push(options === undefined ? [url] : [url, options]);
	};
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
	return requests;
}

describe("Markdown URL links", () => {
	it("opens with the default target on click and the other target on ⌘/Ctrl-click", () => {
		const requests = renderLink("[Docs](https://example.test/docs)");
		const link = screen.getByRole("link", { name: "Docs" });
		fireEvent.click(link);
		fireEvent.click(link, { metaKey: true });
		fireEvent.click(link, { ctrlKey: true });
		expect(requests).toEqual([
			["https://example.test/docs"],
			["https://example.test/docs", { alternate: true }],
			["https://example.test/docs", { alternate: true }],
		]);
	});

	it("offers both open targets and copying the link from the context menu", async () => {
		const copied: string[] = [];
		const writeText = async (value: string) => {
			copied.push(value);
		};
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
		const requests = renderLink("[Docs](https://example.test/docs)");
		const link = screen.getByRole("link", { name: "Docs" });

		fireEvent.contextMenu(link);
		fireEvent.click(await screen.findByText("Open in system browser"));
		expect(requests).toEqual([["https://example.test/docs", { alternate: true }]]);

		fireEvent.contextMenu(link);
		fireEvent.click(await screen.findByText("Open in Vetta"));
		expect(requests).toEqual([
			["https://example.test/docs", { alternate: true }],
			["https://example.test/docs"],
		]);

		fireEvent.contextMenu(link);
		fireEvent.click(await screen.findByText("Copy link"));
		expect(copied).toEqual(["https://example.test/docs"]);
		expect(requests).toHaveLength(2);
	});

	it("hands mail links to the host instead of rendering them inert", () => {
		const requests = renderLink("[Write to us](mailto:hi@example.test)");
		fireEvent.click(screen.getByRole("link", { name: "Write to us" }));
		expect(requests).toEqual([["mailto:hi@example.test"]]);
	});
});
