import { describe, expect, it } from "vitest";
import { createMarkdownResponse } from "../lib/markdown-response";

describe("Markdown caching", () => {
	it("shares only responses whose URL names the language", () => {
		const explicit = createMarkdownResponse("# Vetta", { languageInUrl: true });
		expect(explicit.headers.get("cache-control")).toContain("s-maxage=600");

		const negotiated = createMarkdownResponse("# Vetta", { languageInUrl: false });
		expect(negotiated.headers.get("cache-control")).toBe("private, no-cache");
		expect(negotiated.headers.get("vary")).toBe("Accept-Language, Cookie");
	});
});
