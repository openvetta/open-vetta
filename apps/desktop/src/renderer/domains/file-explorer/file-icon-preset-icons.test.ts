import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 内置文件图标预设是一串 iconify class，规则由 renderer/styles.css 的
 * `@plugin "@iconify/tailwind4"` 在构建期按 desktop 安装的图标集生成。
 * 图标集从 desktop 的依赖里掉出去时 Tailwind 不会报错，只是那套预设的所有图标
 * 都渲染成空格子——所以这里把「预设源码引用的图标集」与「desktop 声明的依赖」绑在一起校验。
 */
const repoRoot = resolve(import.meta.dirname, "../../../../../..");
const desktopRequire = createRequire(resolve(repoRoot, "apps/desktop/package.json"));
const desktopManifest = JSON.parse(readFileSync(resolve(repoRoot, "apps/desktop/package.json"), "utf8")) as {
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
};
const declaredDependencies = { ...desktopManifest.dependencies, ...desktopManifest.devDependencies };

const PRESET_SOURCES = ["packages/theme-ui/src/shared/fileIconThemes.ts", "packages/theme-ui/src/shared/fileIcons.ts"];
const referencedIcons = new Map<string, Set<string>>();
for (const file of PRESET_SOURCES) {
	const source = readFileSync(resolve(repoRoot, file), "utf8");
	for (const match of source.matchAll(/icon-\[([a-z0-9-]+?)--([a-z0-9-]+)\]/g)) {
		const collection = match[1];
		const names = referencedIcons.get(collection) ?? new Set<string>();
		names.add(match[2]);
		referencedIcons.set(collection, names);
	}
}

describe("built-in file icon presets", () => {
	it("reference icon collections installed by desktop", () => {
		const missing = [...referencedIcons.keys()].filter(
			(collection) => !declaredDependencies[`@iconify-json/${collection}`],
		);
		expect(missing).toEqual([]);
	});

	it("only reference icon names that exist in their collection", () => {
		const unknown: string[] = [];
		for (const [collection, names] of referencedIcons) {
			const iconSet = desktopRequire(`@iconify-json/${collection}/icons.json`) as {
				icons: Record<string, unknown>;
				aliases?: Record<string, unknown>;
			};
			for (const name of names) {
				if (!(name in iconSet.icons) && !(iconSet.aliases && name in iconSet.aliases)) {
					unknown.push(`${collection}:${name}`);
				}
			}
		}
		expect(unknown).toEqual([]);
	});
});
