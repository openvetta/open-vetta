/**
 * 画布右键「复制为图片」要和位图形态、下载素材、vetd_export 是同一张图：宿主有离屏
 * 截图时必须走离屏窗口，不能退回画布 iframe 里的 html-to-image——后者重排时按
 * 舍入过的盒宽断行，「发送到对话」这类图标 + 文字的按钮会把最后一个字挤到下一行。
 *
 * 外部边界只有宿主（离屏截图、剪贴板）与图片解码，都用假的代替。
 */
import type { PluginContext } from "@vetta-org/plugin-sdk";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/mockup/load-image", () => ({
	loadImage: async () => ({ naturalWidth: 2160, naturalHeight: 2880 }),
}));

import { copyFrameImage } from "../src/materials/copy-frame-image";
import { setPluginCtx } from "../src/plugin-context";

const OFFSCREEN_PNG = "data:image/png;base64,b2Zmc2NyZWVu";
const frame = { id: "index", width: 1080, height: 1440 };

/** 假宿主：剪贴板记着当前内容，离屏窗口记着渲染过哪些页面。 */
function fakeHost() {
	const clipboard = { image: null as string | null, writes: 0 };
	const offscreenRenders: Record<string, unknown>[] = [];
	return {
		clipboard,
		offscreenRenders,
		ui: {
			copyImage: async (dataUrl: string) => {
				clipboard.image = dataUrl;
				clipboard.writes += 1;
			},
		},
		capture: {
			offscreen: async (options: Record<string, unknown>) => {
				offscreenRenders.push(options);
				return { dataUrl: OFFSCREEN_PNG, scaleFactor: 2 };
			},
		},
	};
}

/** 假画布 iframe：记着用 html-to-image 截过哪些帧。 */
function fakeCanvas() {
	const shots: string[] = [];
	return {
		shots,
		captureInCanvas: async (frameId: string) => {
			shots.push(frameId);
			return "data:image/png;base64,aW4tY2FudmFz";
		},
	};
}

describe("copyFrameImage", () => {
	it("copies the offscreen render, not the in-canvas html-to-image shot", async () => {
		const host = fakeHost();
		const canvas = fakeCanvas();
		setPluginCtx({ capture: host.capture, ui: host.ui } as unknown as PluginContext);

		await copyFrameImage({ port: 4321, frame, captureInCanvas: canvas.captureInCanvas, pixelRatio: 2 });

		expect(canvas.shots).toEqual([]);
		// 带上倍率：1 倍屏上复制出来的图也不糊。
		expect(host.offscreenRenders).toHaveLength(1);
		expect(host.offscreenRenders[0]).toMatchObject({
			url: "http://127.0.0.1:4321/",
			width: 1080,
			height: 1440,
			format: "png",
			pixelRatio: 2,
		});
		expect(host.clipboard).toEqual({ image: OFFSCREEN_PNG, writes: 1 });
	});

	it("falls back to the in-canvas shot only when the host has no offscreen capture", async () => {
		const host = fakeHost();
		const canvas = fakeCanvas();
		setPluginCtx({ ui: host.ui } as unknown as PluginContext);

		await copyFrameImage({ port: 4321, frame, captureInCanvas: canvas.captureInCanvas });

		expect(canvas.shots).toEqual(["index"]);
		expect(host.clipboard.image).toBe("data:image/png;base64,aW4tY2FudmFz");
	});
});
