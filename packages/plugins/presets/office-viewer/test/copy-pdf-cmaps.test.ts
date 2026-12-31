import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { copyPdfCMaps } from "../copy-pdf-cmaps";

const temporaryDirectories: string[] = [];

afterEach(async () => {
	await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("copyPdfCMaps", () => {
	it("ships the pdf.js character maps for Chinese, Japanese and Korean next to the built code", async () => {
		const root = await mkdtemp(join(tmpdir(), "vetta-office-viewer-"));
		temporaryDirectories.push(root);
		await writeFile(join(root, "entry.js"), "export default 1;\n");
		await build({
			root,
			configFile: false,
			logLevel: "silent",
			plugins: [copyPdfCMaps()],
			build: { rollupOptions: { input: join(root, "entry.js") } },
		});

		for (const name of ["GBK-EUC-H", "UniGB-UCS2-H", "UniCNS-UCS2-H", "90ms-RKSJ-H", "KSCms-UHC-H"]) {
			expect(existsSync(join(root, "dist", "assets", "cmaps", `${name}.bcmap`)), name).toBe(true);
		}
	});
});
