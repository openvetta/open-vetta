/**
 * @vitest-environment jsdom
 */
import { filePreviewAtom } from "@shared/store/atoms";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import { imagePreviewItem } from "../lib/image-preview";
import { PreviewableImage } from "./PreviewableImage";

afterEach(cleanup);

describe("imagePreviewItem", () => {
	it("从地址取文件名，data URL 按类型补扩展名，空 alt 使用兜底名", () => {
		expect(imagePreviewItem("https://host/a/b.webp", "图")).toEqual({
			name: "b.webp",
			url: "https://host/a/b.webp",
			kind: "image",
		});
		expect(imagePreviewItem("data:image/png;base64,AAAA", "预览", "image")).toEqual({
			name: "预览.png",
			url: "data:image/png;base64,AAAA",
			kind: "image",
		});
		expect(imagePreviewItem("data:image/webp;base64,AAAA", " ", "fallback").name).toBe("fallback.webp");
	});
});

describe("PreviewableImage", () => {
	it("点击图片在全局灯箱里打开预览", () => {
		const store = createStore();
		render(
			<Provider store={store}>
				<PreviewableImage src="file:///tmp/swarm.webp" alt="蜂巢协作示意" className="mb-4 rounded-xl" />
			</Provider>,
		);

		expect(screen.getByRole("img", { name: "蜂巢协作示意" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "蜂巢协作示意" }));
		expect(store.get(filePreviewAtom)).toEqual({
			name: "swarm.webp",
			url: "file:///tmp/swarm.webp",
			kind: "image",
		});
	});
});
