import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const appRoot = resolve(import.meta.dirname, "..");
const repoRoot = resolve(appRoot, "../..");

function activeIgnoreRules(contents: string): string[] {
	return contents
		.split(/\r?\n/u)
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("#"));
}

describe("Vercel deployment contract", () => {
	it("keeps the public documentation content in the upload", () => {
		const rules = activeIgnoreRules(readFileSync(resolve(repoRoot, ".vercelignore"), "utf8"));

		expect(rules).toContain("/docs");
		expect(rules).not.toContain("docs");
	});

	it("does not require Git history after .git has been excluded", () => {
		const config = JSON.parse(readFileSync(resolve(appRoot, "vercel.json"), "utf8")) as {
			ignoreCommand?: string;
		};

		expect(config.ignoreCommand).toBeUndefined();
	});

	it("deploys only main so pull requests get no Vercel check", () => {
		const config = JSON.parse(readFileSync(resolve(appRoot, "vercel.json"), "utf8")) as {
			git?: { deploymentEnabled?: Record<string, boolean> };
		};

		// `*` would miss branch names that contain a slash.
		expect(config.git?.deploymentEnabled).toEqual({ "**": false, main: true });
	});

	it("keeps documentation pages prerendered instead of rendering per request", () => {
		// Per-request rendering runs a function for every page view and exhausted the
		// hosting quota once; the language must come from the route, not request headers.
		const pagesRoot = resolve(appRoot, "app/[lang]");
		const sources = readdirSync(pagesRoot, { recursive: true, encoding: "utf8" })
			.filter((file) => file.endsWith(".tsx"))
			.map((file) => ({ file, contents: readFileSync(resolve(pagesRoot, file), "utf8") }));

		expect(sources.length).toBeGreaterThan(0);
		for (const { file, contents } of sources) {
			expect(contents, file).not.toMatch(/from "next\/headers"/u);
			expect(contents, file).not.toMatch(/force-dynamic/u);
		}
	});

	it("answers unknown URLs with the shared 404 instead of caching one per URL", () => {
		// Each rendered 404 is a cache write, and scanners try URLs without end.
		const page = readFileSync(resolve(appRoot, "app/[lang]/(docs)/[[...slug]]/page.tsx"), "utf8");

		expect(page).toMatch(/^export const dynamicParams = false;$/mu);
	});

	it("disables automatic prefetch for documentation sidebar links", () => {
		const layout = readFileSync(resolve(appRoot, "app/[lang]/(docs)/layout.tsx"), "utf8");
		const sidebarOptions = layout.match(/\bsidebar\s*=\s*\{\{(.*?)\}\}/su)?.[1];

		expect(sidebarOptions).toMatch(/\bprefetch\s*:\s*false\b/u);
	});
});
