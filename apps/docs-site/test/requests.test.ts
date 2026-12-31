import { createSearchAPI } from "fumadocs-core/search/server";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { docsI18n } from "../lib/i18n";
import { createMarkdownResponse } from "../lib/markdown-response";
import { buildSearchIndex } from "../lib/search-index";
import { proxy, config as proxyConfig } from "../proxy";

const origin = "https://docs.openvetta.com";

describe("search", () => {
	it("indexes translations that share one public URL", async () => {
		const page = (locale: string, title: string) => ({
			url: "/product/models/",
			locale,
			data: { title, structuredData: { headings: [], contents: [] } },
		});
		const indexes = [page("zh", "Vetta 模型"), page("en", "Vetta models")].map((item) => ({
			...buildSearchIndex(item),
			locale: item.locale,
		}));
		expect(new Set(indexes.map((index) => index.id)).size).toBe(2);

		const api = createSearchAPI("advanced", { indexes });
		const response = await api.GET(new Request(`${origin}/api/search/?query=vetta`));
		expect(response.status).toBe(200);
		expect(await response.json()).not.toHaveLength(0);
	});
});

describe("proxy", () => {
	const visit = (path: string, headers?: HeadersInit) => proxy(new NextRequest(`${origin}${path}`, { headers }));

	it("answers malformed percent-encoding with 400", () => {
		expect(visit("/%E0%A4%A").status).toBe(400);
	});

	it("rewrites to the visitor's language", () => {
		const english = visit("/product/models/", { "accept-language": "en-US" });
		expect(english.headers.get("x-middleware-rewrite")).toBe(`${origin}/en/product/models/`);

		const saved = visit("/product/models/", { "accept-language": "en-US", cookie: "FD_LOCALE=zh" });
		expect(saved.headers.get("x-middleware-rewrite")).toBe(`${origin}/zh/product/models/`);
	});

	it("saves an explicit language and redirects to the public URL", () => {
		for (const language of docsI18n.languages) {
			const response = visit(`/${language}/product/models/`);
			expect(response.headers.get("location")).toBe(`${origin}/product/models/`);
			expect(response.cookies.get("FD_LOCALE")?.value).toBe(language);
		}
	});

	it("does not intercept IndexNow root verification text files", () => {
		const pattern = new RegExp(`^${proxyConfig.matcher[0]}$`);
		expect(pattern.test("/1410fb477a6030e6f0a1a278374c9de6.txt")).toBe(false);
		expect(pattern.test("/product/models/")).toBe(true);
	});
});

describe("Markdown caching", () => {
	it("shares only responses whose URL names the language and marks raw Markdown noindex", () => {
		const explicit = createMarkdownResponse("# Vetta", { languageInUrl: true });
		expect(explicit.headers.get("cache-control")).toContain("s-maxage=600");
		expect(explicit.headers.get("x-robots-tag")).toBe("noindex");

		const negotiated = createMarkdownResponse("# Vetta", { languageInUrl: false });
		expect(negotiated.headers.get("cache-control")).toBe("private, no-cache");
		expect(negotiated.headers.get("vary")).toBe("Accept-Language, Cookie");
		expect(negotiated.headers.get("x-robots-tag")).toBe("noindex");
	});
});
