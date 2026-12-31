// @vitest-environment jsdom
import { filePreviewAtom, inlineFilePreviewAtom } from "@shared/store/atoms";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownPreview } from "./MarkdownPreview";

vi.mock("react-i18next", async (original) => ({
	...(await original<typeof import("react-i18next")>()),
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

const readFile = vi.fn(async (_path: string) => ({ content: "aW1n", encoding: "base64" as const }));
const openedSites: string[] = [];
const openExternal = async (url: string) => {
	openedSites.push(url);
};
const scrolled: Element[] = [];

/** jsdom has no workers; answers every formula request with recognisable markup. */
class FormulaWorker {
	onmessage: ((event: MessageEvent) => void) | null = null;
	postMessage(request: { id: number; source: string }) {
		queueMicrotask(() =>
			this.onmessage?.(
				new MessageEvent("message", { data: { id: request.id, html: `<math>${request.source}</math>` } }),
			),
		);
	}
	terminate() {}
}

beforeEach(() => {
	Object.assign(window, {
		vetta: { fs: { readFile }, shell: { openExternal }, markdown: { favicon: vi.fn(async () => null) } },
	});
	Element.prototype.scrollIntoView = function () {
		scrolled.push(this);
	};
	vi.stubGlobal("Worker", FormulaWorker);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
});
afterEach(() => {
	cleanup();
	scrolled.length = 0;
	openedSites.length = 0;
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

function open(content: string) {
	const store = createStore();
	const view = render(
		<Provider store={store}>
			<MarkdownPreview content={content} sourcePath="/repo/README.md" />
		</Provider>,
	);
	return { store, ...view };
}

const README = `<p align="center">
  <img src="docs/banner.webp" alt="Banner">
</p>

<h1 align="center">Open Vetta</h1>

<p align="center">
  <a href="https://example.test"><img src="https://img.example.test/site.svg" alt="Site"></a>
  <a href="LICENSE"><img src="https://img.example.test/license.svg" alt="License"></a>
</p>

<table>
  <tr>
    <td width="67%" valign="top"><sub>Sponsor</sub><br><img src="docs/sponsor.webp" alt="Sponsor banner"></td>
    <td align="center">Become a sponsor</td>
  </tr>
</table>

[Guide](docs/guide%20one.md#setup) and [jump](#为什么选择-open-vetta)

## 为什么选择 Open Vetta

| A | B |
|---|--:|
| 1 | 2 |
`;

describe("Markdown file preview", () => {
	it("lays out a README header, badges and sponsor table and loads its local images", async () => {
		const { container } = open(README);
		const title = screen.getByRole("heading", { name: "Open Vetta", level: 1 });
		expect(title.style.textAlign).toBe("center");
		expect(container.textContent).not.toMatch(/<\/?(p|h1|img|a|table)/);
		expect(screen.queryByTitle(/html/i)).toBeNull();

		expect((await screen.findByRole("img", { name: "Banner" })).getAttribute("src")).toMatch(/^data:image\/webp/);
		await screen.findByRole("img", { name: "Sponsor banner" });
		expect(readFile.mock.calls.map(([path]) => path).sort()).toEqual([
			"/repo/docs/banner.webp",
			"/repo/docs/sponsor.webp",
		]);

		const badge = await screen.findByRole("img", { name: "Site" });
		expect(badge.closest("a")?.children).toHaveLength(1);
		expect(badge.closest("button")).toBeNull();
		const cell = screen.getByText("Sponsor").closest("td");
		expect(cell?.getAttribute("width")).toBe("67%");
		expect(cell?.style.verticalAlign).toBe("top");
		expect(screen.getByRole("cell", { name: "2" }).style.textAlign).toBe("right");
	});

	it("opens linked files beside the document, scrolls to headings and sends websites to the browser", async () => {
		const { store } = open(README);
		fireEvent.click(screen.getByRole("link", { name: "jump" }));
		expect(scrolled.map((element) => element.textContent)).toEqual(["为什么选择 Open Vetta"]);

		fireEvent.click(await screen.findByRole("img", { name: "Site" }));
		expect(openedSites).toEqual(["https://example.test"]);

		fireEvent.click(screen.getByRole("link", { name: "Guide" }));
		expect(store.get(inlineFilePreviewAtom)).toEqual({ name: "guide one.md", path: "/repo/docs/guide one.md" });
		fireEvent.click(await screen.findByRole("img", { name: "License" }));
		expect(store.get(inlineFilePreviewAtom)?.path).toBe("/repo/LICENSE");
		expect(store.get(filePreviewAtom)).toBeNull();

		act(() => store.set(filePreviewAtom, { name: "README.md", path: "/repo/README.md" }));
		fireEvent.click(screen.getByRole("link", { name: "Guide" }));
		expect(store.get(filePreviewAtom)?.path).toBe("/repo/docs/guide one.md");
	});

	it("enlarges an unlinked image on click", async () => {
		const { store } = open(README);
		fireEvent.click(await screen.findByRole("img", { name: "Banner" }));
		expect(store.get(filePreviewAtom)).toMatchObject({ kind: "image" });
	});

	it("drops scripts, styles, frames, handlers and unsafe links", () => {
		const { container } = open(
			[
				"<script>window.pwned = 1</script>",
				"<style>body { display: none }</style>",
				'<iframe src="https://evil.test"></iframe>',
				'<p id="root" style="position:fixed" onclick="pwned()" class="fixed">Safe text</p>',
				'<a href="javascript:alert(1)">bad link</a> <img src="x.png" onerror="pwned()" alt="pic">',
				"<form><input name=q></form><!-- note -->",
			].join("\n\n"),
		);
		expect(container.querySelector("script, style, iframe, form")).toBeNull();
		expect(container.textContent).not.toMatch(/pwned|display: none|note/);
		const text = screen.getByText("Safe text");
		expect(text.id).toBe("user-content-root");
		expect(text.style.position).toBe("");
		expect(text.classList.contains("fixed")).toBe(false);
		expect(container.innerHTML).not.toMatch(/javascript:|onclick|onerror/);
	});

	it("keeps formulas, task lists, code, SVG and footnotes working next to HTML", async () => {
		const { container } = open(
			'<b>Bold</b> $x^2$\n\n- [x] done\n\n```ts\nconst a = 1;\n```\n\n<svg viewBox="0 0 1 1"><g/></svg>\n\nNote[^1]\n\n[^1]: The footnote\n',
		);
		await waitFor(() => expect(container.querySelector("math")).not.toBeNull());
		expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
		await waitFor(() => expect(container.textContent).toContain("const a = 1;"));
		expect(container.querySelector('img[src^="data:image/svg+xml"]')).not.toBeNull();
		fireEvent.click(screen.getByRole("link", { name: "1" }));
		expect(scrolled[0]?.textContent).toContain("The footnote");
	});

	it("shows the picture source of the current theme", async () => {
		open(
			'<picture><source media="(prefers-color-scheme: dark)" srcset="https://a.test/dark.png"><source media="(prefers-color-scheme: light)" srcset="https://a.test/light.png"><img src="https://a.test/default.png" alt="Logo" width="120" height="40"></picture>',
		);
		const logo = await screen.findByRole("img", { name: "Logo" });
		expect(logo.getAttribute("src")).toMatch(/\/(dark|light)\.png$/);
	});
});
