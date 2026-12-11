// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SidebarTopBar } from "./SidebarTopBar";

// jsdom 的 navigator.platform 是空串，这里走的是 Windows / Linux 的品牌位。
describe("SidebarTopBar brand", () => {
	it("shows the host's brand icon in place of the Vetta wordmark", () => {
		const markup = renderToStaticMarkup(
			<SidebarTopBar floating={false} labels={{ hide: "Hide" }} brandIcon={<img data-testid="brand" alt="" />} />,
		);
		expect(markup).toContain('data-testid="brand"');
		expect(markup).not.toContain(">Vetta<");
	});

	it("falls back to the Vetta wordmark when no icon is given", () => {
		const markup = renderToStaticMarkup(<SidebarTopBar floating={false} labels={{ hide: "Hide" }} />);
		expect(markup).toContain(">Vetta<");
	});
});
