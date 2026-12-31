import { readdirSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import contentDates from "../lib/seo/content-dates.generated.json";
import { getContentLastModified } from "../lib/seo/last-modified";
import { absolutizeMarkdownLinks } from "../lib/seo/llms";

const docsRoot = resolve(import.meta.dirname, "../content/docs");
const origin = "https://docs.example.test";

function listContentKeys(directory = docsRoot): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = resolve(directory, entry.name);
		if (entry.isDirectory()) return listContentKeys(path);
		return /\.mdx?$/u.test(entry.name) ? [relative(docsRoot, path).split(sep).join("/")] : [];
	});
}

describe("content dates manifest", () => {
	it("has a valid date for every documentation page and no stale entries", () => {
		const keys = listContentKeys().sort();

		expect(Object.keys(contentDates).sort()).toEqual(keys);
		for (const iso of Object.values(contentDates as Record<string, string>)) {
			expect(Number.isNaN(Date.parse(iso))).toBe(false);
		}
	});

	it("resolves last-modified dates for both absolute and Fumadocs relative paths", () => {
		const absoluteModified = getContentLastModified(resolve(docsRoot, "product/models.mdx"));
		const relativeModified = getContentLastModified("content/docs/product/models.mdx");
		const uncommittedRelative = getContentLastModified("content/docs/product/local-models.mdx");

		expect(absoluteModified).toBeDefined();
		expect(Number.isNaN(Date.parse(absoluteModified ?? ""))).toBe(false);
		expect(relativeModified).toBeDefined();
		expect(Number.isNaN(Date.parse(relativeModified ?? ""))).toBe(false);
		expect(uncommittedRelative).toBeDefined();
		expect(Number.isNaN(Date.parse(uncommittedRelative ?? ""))).toBe(false);
		expect(getContentLastModified("")).toBeUndefined();
	});
});

describe("llms.txt links", () => {
	it("turns root-relative links into canonical absolute URLs and leaves other links alone", () => {
		const markdown = [
			"- [Quick start](/getting-started): install",
			"- [Models](/product/models/): configure",
			"- [Section](/product/mcp/#minimal-verification-task): anchor",
			"- [Section without slash](/product/mcp#setup): anchor",
			"- [Site](https://www.openvetta.com): website",
			"- [Protocol relative](//cdn.example.test/a): cdn",
		].join("\n");

		expect(absolutizeMarkdownLinks(markdown, origin).split("\n")).toEqual([
			`- [Quick start](${origin}/getting-started/): install`,
			`- [Models](${origin}/product/models/): configure`,
			`- [Section](${origin}/product/mcp/#minimal-verification-task): anchor`,
			`- [Section without slash](${origin}/product/mcp/#setup): anchor`,
			"- [Site](https://www.openvetta.com): website",
			"- [Protocol relative](//cdn.example.test/a): cdn",
		]);
	});
});
