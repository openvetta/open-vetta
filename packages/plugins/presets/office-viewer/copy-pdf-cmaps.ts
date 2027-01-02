import { cpSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import type { Plugin } from "vite";

const pdfjsCMapsDir = resolve(dirname(createRequire(import.meta.url).resolve("pdfjs-dist")), "../cmaps");

/** 把 pdf.js 按需读取的字符映射放进 dist/assets/cmaps/；插件包只收 dist/assets/，放在别处不会随包发布。 */
export function copyPdfCMaps(): Plugin {
	return {
		name: "office-viewer-copy-pdf-cmaps",
		apply: "build",
		writeBundle({ dir }) {
			if (!dir) throw new Error("office-viewer build has no output directory");
			cpSync(pdfjsCMapsDir, join(dir, "assets", "cmaps"), { recursive: true });
		},
	};
}
