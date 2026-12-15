import type { PluginFsEntry } from "@vetta-org/plugin-sdk";
import { describe, expect, it } from "vitest";
import { formatModified, formatSize, pickPptxFiles, previewRef } from "../src/panel-model";

function entry(name: string, patch: Partial<PluginFsEntry> = {}): PluginFsEntry {
	return {
		name,
		path: `/work/${name}`,
		isDirectory: false,
		size: 1024,
		modifiedAt: 1_700_000_000_000,
		...patch,
	};
}

describe("pickPptxFiles", () => {
	it("只保留 .pptx（大小写不敏感）并按修改时间倒序", () => {
		const files = pickPptxFiles([
			entry("old.pptx", { modifiedAt: 1 }),
			entry("notes.md", { modifiedAt: 9 }),
			entry("NEW.PPTX", { modifiedAt: 5, path: "/work/NEW.PPTX" }),
			entry("folder.pptx", { isDirectory: true, modifiedAt: 9 }),
		]);
		expect(files.map((file) => file.name)).toEqual(["NEW.PPTX", "old.pptx"]);
	});

	it("同一时间戳按名字稳定排序，列表不会每次刷新都跳", () => {
		const files = pickPptxFiles([entry("b.pptx"), entry("a.pptx")]);
		expect(files.map((file) => file.name)).toEqual(["a.pptx", "b.pptx"]);
	});

	it("空目录返回空数组", () => {
		expect(pickPptxFiles([])).toEqual([]);
	});
});

describe("formatSize", () => {
	it("按量级切换单位", () => {
		expect(formatSize(512)).toBe("512 B");
		expect(formatSize(2048)).toBe("2 KB");
		expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB");
	});

	it("非法值返回空串，不显示 NaN", () => {
		expect(formatSize(Number.NaN)).toBe("");
		expect(formatSize(-1)).toBe("");
	});
});

describe("formatModified", () => {
	it("无效时间返回空串", () => {
		expect(formatModified(0)).toBe("");
		expect(formatModified(Number.NaN)).toBe("");
	});

	it("有效时间给出本地化日期", () => {
		expect(formatModified(Date.UTC(2026, 0, 2), "en-US")).toMatch(/2026/);
	});
});

describe("previewRef", () => {
	it("补齐 name，宿主按扩展名挑预览器", () => {
		expect(previewRef("/work/deck.pptx")).toEqual({ path: "/work/deck.pptx", name: "deck.pptx" });
	});

	it("Windows 路径取 basename", () => {
		expect(previewRef("C:\\work\\deck.pptx").name).toBe("deck.pptx");
	});
});
