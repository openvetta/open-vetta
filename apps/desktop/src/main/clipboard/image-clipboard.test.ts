import type { NativeImage } from "electron";
import { describe, expect, it, vi } from "vitest";
import { type ImageClipboardDependencies, writeClipboardImage } from "./image-clipboard";

vi.mock("electron", () => ({ clipboard: {}, nativeImage: {} }));

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const PNG_URL = `data:image/png;base64,${PNG_BYTES.toString("base64")}`;
const REENCODED = Buffer.from([0x89, 0x50, 0x4e, 0x47, 9, 9]);

type ClipboardWrite = { kind: "buffer"; format: string; data: Buffer } | { kind: "image"; image: NativeImage };

/** 记下每一次原生写入，测试断言剪贴板最终收到了什么、写了几次。 */
function setup(platform: NodeJS.Platform, empty = false) {
	const writes: ClipboardWrite[] = [];
	const image = { isEmpty: () => empty, toPNG: () => REENCODED } as unknown as NativeImage;
	const dependencies: ImageClipboardDependencies = {
		clipboard: {
			writeBuffer: (format, data) => {
				writes.push({ kind: "buffer", format, data });
			},
			writeImage: (written) => {
				writes.push({ kind: "image", image: written });
			},
		},
		nativeImage: { createFromDataURL: () => image },
		platform,
	};
	return { writes, image, dependencies };
}

describe("writeClipboardImage", () => {
	it("writes the PNG bytes as-is in one native write on macOS, so clipboard history sees them at the change", () => {
		const { writes, dependencies } = setup("darwin");
		writeClipboardImage(PNG_URL, dependencies);
		expect(writes).toEqual([{ kind: "buffer", format: "public.png", data: PNG_BYTES }]);
	});

	it("converts other formats to PNG before touching the macOS clipboard", () => {
		const { writes, dependencies } = setup("darwin");
		writeClipboardImage("data:image/jpeg;base64,/9j/AAE=", dependencies);
		expect(writes).toEqual([{ kind: "buffer", format: "public.png", data: REENCODED }]);
	});

	it("keeps writeImage on Windows and Linux", () => {
		for (const platform of ["win32", "linux"] as const) {
			const { writes, image, dependencies } = setup(platform);
			writeClipboardImage(PNG_URL, dependencies);
			expect(writes).toEqual([{ kind: "image", image }]);
		}
	});

	it("rejects bad input without touching the clipboard", () => {
		const invalid = setup("darwin");
		expect(() => writeClipboardImage("data:text/plain;base64,AA==", invalid.dependencies)).toThrow(
			"Invalid image data URL",
		);
		const empty = setup("darwin", true);
		expect(() => writeClipboardImage(PNG_URL, empty.dependencies)).toThrow("decoded to an empty image");
		expect(invalid.writes).toEqual([]);
		expect(empty.writes).toEqual([]);
	});
});
