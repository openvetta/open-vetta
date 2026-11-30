import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReleaseNoteMarkdown } from "./ReleaseNoteMarkdown";

function renderNote(note: string): string {
	return renderToStaticMarkup(<ReleaseNoteMarkdown>{note}</ReleaseNoteMarkdown>);
}

describe("ReleaseNoteMarkdown", () => {
	it("opens web links in a new window so the host hands them to the system browser", () => {
		const html = renderNote("See [the issue](https://github.com/openvetta/open-vetta/issues/8).");

		expect(html).toContain('href="https://github.com/openvetta/open-vetta/issues/8"');
		expect(html).toContain('target="_blank"');
		expect(html).toContain('rel="noopener noreferrer"');
	});

	it("renders non-web links as plain text so clicking cannot navigate the app window", () => {
		const html = renderNote("Read [the docs](./docs/guide.md).");

		expect(html).not.toContain("<a");
		expect(html).toContain("the docs");
	});

	it("keeps a release image hidden until it loads, so a failed load shows nothing", () => {
		const url = "https://github.com/openvetta/open-vetta/releases/download/v0.6.34/whats-new-zh.webp";
		const html = renderNote(`![本版介绍](${url})\n\n- 一条`);

		expect(html).toContain(`src="${url}"`);
		expect(html).toContain('alt="本版介绍"');
		expect(html).toContain('data-release-image="loading"');
		expect(html).toMatch(/<img[^>]*class="hidden"/);
		expect(html).not.toContain('loading="lazy"');
	});

	it("does not load images from non-https addresses", () => {
		for (const src of ["file:///etc/hosts", "http://example.com/a.png"]) {
			const html = renderNote(`![x](${src})`);
			expect(html).not.toContain("<img");
			expect(html).toContain('data-release-image="failed"');
		}
	});

	it("shows inline image data used by the development preview, but no other data URLs", () => {
		const html = renderNote("![预览](data:image/webp;base64,UklGRg==)");
		expect(html).toContain('src="data:image/webp;base64,UklGRg=="');
		expect(renderNote("![x](data:text/html;base64,PGI+)")).not.toContain("<img");
	});
});
