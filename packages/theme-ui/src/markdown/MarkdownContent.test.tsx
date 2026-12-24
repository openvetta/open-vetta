// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MarkdownDefinition } from "./definition";
import { MarkdownContent } from "./MarkdownContent";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// jsdom 没有 ResizeObserver，表格组件依赖它做宽度测量。
if (typeof globalThis.ResizeObserver !== "function") {
	globalThis.ResizeObserver = class {
		observe(): void {}
		unobserve(): void {}
		disconnect(): void {}
	} as unknown as typeof ResizeObserver;
}

const mounted: Root[] = [];

const hostProps = {
	theme: "light",
	labels: { copy: "Copy", copied: "Copied" },
	getFileIconClass: () => "",
	onOpenFile: () => {},
	onOpenUrl: () => {},
} as const;

/** Stands in for a parser bug: throws whenever the source contains BOOM. */
const failingDefinition: MarkdownDefinition = {
	remarkPlugins: [
		() => (_tree: unknown, file: { value: unknown }) => {
			if (String(file.value).includes("BOOM")) throw new RangeError("Cannot access index `8` in a splice buffer");
		},
	],
};

describe("MarkdownContent", () => {
	afterEach(() => {
		for (const root of mounted.splice(0)) act(() => root.unmount());
		vi.restoreAllMocks();
	});

	it("falls back to plain text when parsing fails, and recovers once the text changes", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const container = document.createElement("div");
		const root = createRoot(container);
		mounted.push(root);

		act(() => root.render(<MarkdownContent text={"**BOOM** 第一行\n第二行"} definition={failingDefinition} {...hostProps} />));
		expect(container.querySelector("strong")).toBeNull();
		expect(container.textContent).toBe("**BOOM** 第一行\n第二行");

		act(() => root.render(<MarkdownContent text="**fine**" definition={failingDefinition} {...hostProps} />));
		expect(container.querySelector("strong")?.textContent).toBe("fine");
	});

	it("图片地址不受支持时提示加载失败，不停在加载占位", async () => {
		const container = document.createElement("div");
		const root = createRoot(container);
		mounted.push(root);

		await act(async () => root.render(<MarkdownContent text="![插画](unknown-scheme://a.png)" {...hostProps} />));
		expect(container.querySelector('[aria-busy="true"]')).toBeNull();
		expect(container.querySelector('[role="status"]')?.textContent).toContain("插画");
		expect(container.querySelector("button")).toBeNull();
	});

	it("正文里插件生成的图片能显示出来", async () => {
		const url = "vetta-media://local/stream?path=C%3A%5CUsers%5Cu%5C.vetta%5Cplugin-data%5Cimage-gen%5Cblobs%5Ca.blob&mime=image%2Fpng";
		const container = document.createElement("div");
		const root = createRoot(container);
		mounted.push(root);

		await act(async () => root.render(<MarkdownContent text={`效果：\n\n![插画](${url})`} {...hostProps} />));
		expect(container.querySelector("img")?.getAttribute("src")).toBe(url);
	});

	it("超长表格直接按纯文本渲染，不进 Markdown 管线", () => {
		let text = "| id | user | amount | status |\n|---|---|---|---|\n";
		for (let index = 0; index < 4000; index += 1) text += `| ${index} | usr_${index} | ${index * 3} | ok |\n`;
		const container = document.createElement("div");
		const root = createRoot(container);
		mounted.push(root);

		act(() => root.render(<MarkdownContent text={text} {...hostProps} />));

		expect(container.querySelector("table")).toBeNull();
		expect(container.querySelector("td")).toBeNull();
		expect(container.textContent).toContain("| 3999 | usr_3999 | 11997 | ok |");
	});

	it("短表格仍然按表格渲染", () => {
		const container = document.createElement("div");
		const root = createRoot(container);
		mounted.push(root);

		act(() => root.render(<MarkdownContent text={"| id | status |\n|---|---|\n| 1 | ok |\n"} {...hostProps} />));

		expect(container.querySelector("table")).not.toBeNull();
		expect(container.querySelector("td")?.textContent).toBe("1");
	});
});
