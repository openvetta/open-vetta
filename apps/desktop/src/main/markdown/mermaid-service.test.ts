import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MERMAID_SCRIPT_FILE, resolveMermaidScriptPath } from "./mermaid-service.js";

const tempDirs: string[] = [];

afterEach(async () => {
	for (const dir of tempDirs.splice(0)) {
		await rm(dir, { recursive: true, force: true });
	}
});

describe("resolveMermaidScriptPath", () => {
	it("prefers mermaid.min.js emitted alongside the main bundle when present", async () => {
		const dir = await mkdtemp(join(tmpdir(), "vetta-mermaid-asset-"));
		tempDirs.push(dir);
		const bundled = join(dir, MERMAID_SCRIPT_FILE);
		await writeFile(bundled, "/* bundled */", "utf8");

		expect(resolveMermaidScriptPath(dir)).toBe(bundled);
	});

	it("falls back to node_modules mermaid/dist/mermaid.min.js when no bundled asset exists", async () => {
		const dir = await mkdtemp(join(tmpdir(), "vetta-mermaid-fallback-"));
		tempDirs.push(dir);

		const resolved = resolveMermaidScriptPath(dir);
		expect(resolved.endsWith(join("mermaid", "dist", "mermaid.min.js"))).toBe(true);
		expect(existsSync(resolved)).toBe(true);
	});
});
