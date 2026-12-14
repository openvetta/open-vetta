import { mkdtemp, readFile, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NativeImage } from "electron";
import { afterEach, describe, expect, it } from "vitest";
import { encodeIco, writeIconFile } from "./windows-icon-file.js";

const roots: string[] = [];
afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** 按 ICO 目录项把每张图切出来，等同系统读取图标的方式。 */
function readIco(ico: Buffer): Array<{ size: number; data: string }> {
	expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]);
	return Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
		const entry = 6 + 16 * index;
		const offset = ico.readUInt32LE(entry + 12);
		return {
			size: ico.readUInt8(entry) || 256,
			data: ico.subarray(offset, offset + ico.readUInt32LE(entry + 8)).toString(),
		};
	});
}

function fakeImage(label: string): NativeImage {
	return {
		resize: ({ width }: { width: number }) => ({ toPNG: () => Buffer.from(`${label}-${width}`) }),
	} as unknown as NativeImage;
}

describe("Windows 图标文件", () => {
	it("每个尺寸都能按目录项取回原图，256 按规范记为 0", () => {
		const ico = encodeIco([
			{ size: 16, png: Buffer.from("small") },
			{ size: 256, png: Buffer.from("large-image") },
		]);
		expect(readIco(ico)).toEqual([
			{ size: 16, data: "small" },
			{ size: 256, data: "large-image" },
		]);
	});

	it("自动建目录；同一张图不重写，图变了才更新", async () => {
		const root = await mkdtemp(join(tmpdir(), "vetta-ico-"));
		roots.push(root);
		const path = join(root, "icons", "mini.ico");
		writeIconFile(path, fakeImage("v1"));
		const old = new Date(1_000_000);
		await utimes(path, old, old);

		writeIconFile(path, fakeImage("v1"));
		expect((await stat(path)).mtimeMs).toBe(old.getTime());

		writeIconFile(path, fakeImage("v2"));
		expect(readIco(await readFile(path)).map(({ data }) => data)).toContain("v2-256");
	});
});
