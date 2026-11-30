/**
 * 画布右键「复制为图片」要和位图形态、下载素材、vetd_export 是同一张图：宿主有离屏
 * 截图时必须走离屏窗口，不能退回画布 iframe 里的 html-to-image——后者重排时按
 * 舍入过的盒宽断行，「发送到对话」这类图标 + 文字的按钮会把最后一个字挤到下一行。
 *
 * 外部边界只有宿主（离屏截图、剪贴板）与图片解码，都用假的代替。
 */
import type { PluginContext } from "@vetta-org/plugin-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/mockup/load-image", () => ({
	loadImage: async () => ({ naturalWidth: 2160, naturalHeight: 2880 }),
}));

import { copyFrameImage } from "../src/materials/copy-frame-image";
import { setPluginCtx } from "../src/plugin-context";

const OFFSCREEN_PNG = "data:image/png;base64,b2Zmc2NyZWVu";
const frame = { id: "index", width: 1080, height: 1440 };

describe("copyFrameImage", () => {
	const copyImage = vi.fn(async () => {});
	const offscreen = vi.fn(async () => ({ dataUrl: OFFSCREEN_PNG, scaleFactor: 2 }));
	const captureInCanvas = vi.fn(async () => "data:image/png;base64,aW4tY2FudmFz");

	beforeEach(() => {
		copyImage.mockClear();
		offscreen.mockClear();
		captureInCanvas.mockClear();
	});

	it("copies the offscreen render, not the in-canvas html-to-image shot", async () => {
		setPluginCtx({ capture: { offscreen }, ui: { copyImage } } as unknown as PluginContext);

		await copyFrameImage({ port: 4321, frame, captureInCanvas, pixelRatio: 2 });

		expect(captureInCanvas).not.toHaveBeenCalled();
		// 带上倍率：1 倍屏上复制出来的图也不糊。
		expect(offscreen).toHaveBeenCalledWith(
			expect.objectContaining({ url: "http://127.0.0.1:4321/", width: 1080, height: 1440, format: "png", pixelRatio: 2 }),
		);
		expect(copyImage).toHaveBeenCalledTimes(1);
		expect(copyImage).toHaveBeenCalledWith(OFFSCREEN_PNG);
	});

	it("falls back to the in-canvas shot only when the host has no offscreen capture", async () => {
		setPluginCtx({ ui: { copyImage } } as unknown as PluginContext);

		await copyFrameImage({ port: 4321, frame, captureInCanvas });

		expect(captureInCanvas).toHaveBeenCalledWith("index");
		expect(copyImage).toHaveBeenCalledWith("data:image/png;base64,aW4tY2FudmFz");
	});
});
