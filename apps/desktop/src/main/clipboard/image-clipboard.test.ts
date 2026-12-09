import type { NativeImage } from "electron";
import { describe, expect, it, vi } from "vitest";
import { type ImageClipboardDependencies, writeClipboardImage } from "./image-clipboard";

vi.mock("electron", () => ({ clipboard: {}, nativeImage: {} }));

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const PNG_URL = `data:image/png;base64,${PNG_BYTES.toString("base64")}`;
const REENCODED = Buffer.from([0x89, 0x50, 0x4e, 0x47, 9, 9]);

function setup(platform: NodeJS.Platform, empty = false) {
	const clipboard = { writeBuffer: vi.fn(), writeImage: vi.fn() };
	const image = { isEmpty: () => empty, toPNG: () => REENCODED } as unknown as NativeImage;
	const dependencies: ImageClipboardDependencies = {
		clipboard,
		nativeImage: { createFromDataURL: () => image },
		platform,
	};
	return { clipboard, image, dependencies };
}

describe("writeClipboardImage", () => {
	it("writes the PNG bytes as-is in one native write on macOS, so clipboard history sees them at the change", () => {
		const { clipboard, dependencies } = setup("darwin");
		writeClipboardImage(PNG_URL, dependencies);
		expect(clipboard.writeBuffer).toHaveBeenCalledTimes(1);
		expect(clipboard.writeBuffer).toHaveBeenCalledWith("public.png", PNG_BYTES);
		expect(clipboard.writeImage).not.toHaveBeenCalled();
	});

	it("converts other formats to PNG before touching the macOS clipboard", () => {
		const { clipboard, dependencies } = setup("darwin");
		writeClipboardImage("data:image/jpeg;base64,/9j/AAE=", dependencies);
		expect(clipboard.writeBuffer).toHaveBeenCalledWith("public.png", REENCODED);
	});

	it("keeps writeImage on Windows and Linux", () => {
		for (const platform of ["win32", "linux"] as const) {
			const { clipboard, image, dependencies } = setup(platform);
			writeClipboardImage(PNG_URL, dependencies);
			expect(clipboard.writeImage).toHaveBeenCalledWith(image);
			expect(clipboard.writeBuffer).not.toHaveBeenCalled();
		}
	});

	it("rejects bad input without touching the clipboard", () => {
		const { clipboard, dependencies } = setup("darwin");
		expect(() => writeClipboardImage("data:text/plain;base64,AA==", dependencies)).toThrow("Invalid image data URL");
		const empty = setup("darwin", true);
		expect(() => writeClipboardImage(PNG_URL, empty.dependencies)).toThrow("decoded to an empty image");
		expect(clipboard.writeBuffer).not.toHaveBeenCalled();
		expect(empty.clipboard.writeBuffer).not.toHaveBeenCalled();
	});
});
