// @vitest-environment jsdom

import { pluginFilePreviewsAtom } from "@shared/store/atoms";
import { cleanup, render, screen } from "@testing-library/react";
import type { PluginFilePreviewProps } from "@vetta-org/plugin-sdk";
import { FilePreview } from "@vetta-org/theme-ui/plugin-ui";
import { getDefaultStore } from "jotai";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PluginFilePreviewProvider } from "./PluginFilePreviewProvider";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

// jsdom 没有 blob 地址：按 Chromium 的语义补一份，地址只在 revoke 之前可读。
const blobs = new Map<string, Blob>();
const realFetch = globalThis.fetch;

/** jsdom 的 Blob 没有 arrayBuffer()，走 FileReader。 */
function readBlob(blob: Blob): Promise<ArrayBuffer> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as ArrayBuffer);
		reader.onerror = () => reject(reader.error);
		reader.readAsArrayBuffer(blob);
	});
}

beforeEach(() => {
	let next = 0;
	URL.createObjectURL = (blob: Blob) => {
		const url = `blob:vetta-test/${next++}`;
		blobs.set(url, blob);
		return url;
	};
	URL.revokeObjectURL = (url: string) => {
		blobs.delete(url);
	};
	vi.stubGlobal("fetch", async (input: string) => {
		const blob = blobs.get(input);
		if (!blob) return realFetch(input);
		return new Response(await readBlob(blob));
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	getDefaultStore().set(pluginFilePreviewsAtom, []);
	expect(blobs.size).toBe(0);
});

/** Stands in for the office-viewer preset: reads the bytes it was handed and reports them. */
function DocxProbe({ file }: PluginFilePreviewProps): JSX.Element {
	const [bytes, setBytes] = useState<number[] | null>(null);
	useEffect(() => {
		void file.readBytes().then((buffer) => setBytes([...new Uint8Array(buffer)]));
	}, [file]);
	return (
		<p data-testid="docx-probe">
			{file.name} · {file.extension} · {bytes ? bytes.join(",") : "loading"}
		</p>
	);
}

describe("PluginFilePreviewProvider", () => {
	it("hands a plugin's in-memory document to the previewer registered for its extension", async () => {
		getDefaultStore().set(pluginFilePreviewsAtom, [
			{ pluginId: "office-viewer", extensions: ["docx"], component: DocxProbe },
		]);
		const before = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00]);

		render(
			<PluginFilePreviewProvider>
				<FilePreview name="验收报告.docx" data={before} />
			</PluginFilePreviewProvider>,
		);

		expect(await screen.findByText("验收报告.docx · docx · 80,75,3,4,255,0")).toBeTruthy();
	});

	it("shows the host's cannot-preview state for formats nothing renders", async () => {
		render(
			<PluginFilePreviewProvider>
				<FilePreview name="试运行申请表.doc" data={new Uint8Array([0xd0, 0xcf])} />
			</PluginFilePreviewProvider>,
		);

		expect(await screen.findByText("试运行申请表.doc")).toBeTruthy();
		expect(screen.getByText("fileEditor.unsupported")).toBeTruthy();
	});
});
