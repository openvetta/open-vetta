// @vitest-environment jsdom
/**
 * 涂鸦当纹理用时的构图：与网格、涟漪一样向外淡出（而不是对话页那个上下渐隐），
 * 但不带环境光晕——两件事都容易被改回去，改回去就会在页面上看到明显差别。
 */
import { NEW_SESSION_TEXTURE_MASK } from "@vetta-org/theme-ui/chat/NewSessionBackground";
import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DoodleTexture } from "./DoodleTexture";

describe("DoodleTexture", () => {
	it("画一层细线图标，并按新会话页的规矩向外淡出", () => {
		const { container } = render(<DoodleTexture />);

		const svg = container.querySelector("svg");
		expect(svg).not.toBeNull();

		const layer = svg?.closest("[aria-hidden]") as HTMLElement;
		expect(layer.getAttribute("style")).toContain(NEW_SESSION_TEXTURE_MASK.split(",")[0]);
	});

	it("容器变宽后遮罩与填充换成盖得住它的像素尺寸，不留空白（活动面板开→拖宽→关）", () => {
		let notify: ((entries: { contentRect: { width: number; height: number } }[]) => void) | null = null;
		class ResizeObserverStub {
			constructor(cb: typeof notify) {
				notify = cb;
			}
			observe(): void {}
			disconnect(): void {}
		}
		vi.stubGlobal("ResizeObserver", ResizeObserverStub);
		try {
			const { container } = render(<DoodleTexture />);
			// 画布按档位预留，会比容器大一截；要紧的是每一层都是具体像素、都盖住容器。
			const expectCovers = (width: number, height: number): void => {
				act(() => notify?.([{ contentRect: { width, height } }]));
				const nodes = [...container.querySelectorAll("mask, mask > rect, svg > rect")];
				expect(nodes.length).toBeGreaterThan(0);
				for (const node of nodes) {
					expect(node.getAttribute("width")).toMatch(/^\d+$/);
					expect(node.getAttribute("height")).toMatch(/^\d+$/);
					expect(Number(node.getAttribute("width"))).toBeGreaterThanOrEqual(width);
					expect(Number(node.getAttribute("height"))).toBeGreaterThanOrEqual(height);
				}
			};
			expectCovers(600, 400);
			expect(container.querySelector("mask")?.getAttribute("maskUnits")).toBe("userSpaceOnUse");
			expectCovers(1400, 900);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("不叠环境光晕：那团光会和密集的纹路糊在一起", () => {
		const { container } = render(<DoodleTexture />);

		const glow = Array.from(container.querySelectorAll<HTMLElement>("div")).find((node) =>
			(node.getAttribute("style") ?? "").includes("var(--primary)"),
		);
		expect(glow).toBeUndefined();
	});
});
