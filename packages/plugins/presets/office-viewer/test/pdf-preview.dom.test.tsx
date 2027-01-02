// @vitest-environment jsdom
import type { PluginFilePreviewProps } from "@vetta-org/plugin-sdk";
import type { ButtonHTMLAttributes } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getDocument } = vi.hoisted(() => {
	// PdfPreview 在模块加载时就创建 worker 的 blob URL，jsdom 没有这个 API。
	URL.createObjectURL = () => "blob:pdf-worker";
	return { getDocument: vi.fn() };
});

vi.mock("pdfjs-dist", () => ({
	GlobalWorkerOptions: {},
	RenderingCancelledException: class extends Error {},
	getDocument,
}));
vi.mock("@vetta-org/plugin-sdk", () => {
	const translation = { t: (key: string) => key };
	return { useTranslation: () => translation };
});
vi.mock("@vetta-org/ui", () => ({
	Button: ({ children, onClick, disabled }: ButtonHTMLAttributes<HTMLButtonElement>) => (
		<button type="button" onClick={onClick} disabled={disabled}>
			{children}
		</button>
	),
}));

import { PdfPreview } from "../src/components/PdfPreview";

const file = { name: "invoice.pdf", getUrl: () => "vetta-file://invoice.pdf" } as PluginFilePreviewProps["file"];

let root: Root;
let container: HTMLDivElement;
let drawnText: string[];

/** 与 pdf.js 一致：映射文件地址由 cMapUrl 直接拼上映射名得到，读不到时漏画文字而不报错。 */
function openPdfNamingCharacterMap({ cMapUrl, cMapPacked }: { cMapUrl?: string; cMapPacked?: boolean }) {
	const canReadMap = cMapPacked === true && `${cMapUrl}GBK-EUC-H.bcmap`.endsWith("/cmaps/GBK-EUC-H.bcmap");
	const page = {
		getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }),
		render: () => {
			drawnText.push("No. 0042");
			if (canReadMap) drawnText.push("电子发票");
			return { promise: Promise.resolve(), cancel: () => {} };
		},
	};
	return { promise: Promise.resolve({ numPages: 1, getPage: async () => page }), destroy: async () => {} };
}

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			disconnect(): void {}
		},
	);
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
	drawnText = [];
	getDocument.mockImplementation(openPdfNamingCharacterMap);
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
});

afterEach(async () => {
	await act(async () => root.unmount());
	container.remove();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("PdfPreview", () => {
	it("draws Chinese text from a PDF that only names a predefined character map", async () => {
		await act(async () => root.render(<PdfPreview file={file} />));
		await vi.waitFor(() => expect(drawnText).toEqual(["No. 0042", "电子发票"]));
	});
});
