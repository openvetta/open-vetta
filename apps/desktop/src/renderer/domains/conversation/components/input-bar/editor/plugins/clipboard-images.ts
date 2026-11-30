import { extractVettaUserMessageClipboardImages } from "@/shared/clipboard";
import type { Base64Image } from "../persistImages";

interface ClipboardDataLike {
	readonly items: ArrayLike<DataTransferItem>;
	getData(format: string): string;
}

export interface VettaMessageClipboardImages {
	kind: "vetta-message";
	images: Base64Image[];
	messageText: string;
}

export type ClipboardImages = VettaMessageClipboardImages | { kind: "files"; files: File[] };

export function readVettaMessageClipboardImages(html: string, text: string): VettaMessageClipboardImages | null {
	const images = extractVettaUserMessageClipboardImages(html);
	return images.length > 0 ? { kind: "vetta-message", images, messageText: text } : null;
}

export function readClipboardImageFiles(clipboardData: Pick<ClipboardDataLike, "items">): File[] {
	return Array.from(clipboardData.items)
		.filter((item) => item.kind === "file" && item.type.startsWith("image/"))
		.map((item) => item.getAsFile())
		.filter((file): file is File => file !== null);
}

export function readClipboardImages(clipboardData: ClipboardDataLike): ClipboardImages {
	// The native clipboard also exposes the first image as a file. Prefer the marked
	// HTML entry so a multi-image message does not duplicate that first image.
	const richMessage = readVettaMessageClipboardImages(
		clipboardData.getData("text/html"),
		clipboardData.getData("text/plain"),
	);
	if (richMessage) return richMessage;
	return { kind: "files", files: readClipboardImageFiles(clipboardData) };
}

export interface ClipboardDiskFile {
	readonly file: File;
	readonly path: string;
	readonly name: string;
	readonly isDirectory: boolean;
	readonly sizeBytes: number;
}

/**
 * 访达 ⌘C 复制的文件/文件夹：剪贴板里是带本机路径的 File，没有可插入的文本。
 * 截图、网页里复制的图片也是 File，但解析不出路径，不在此列。
 */
export function readClipboardDiskFiles(
	clipboardData: Pick<ClipboardDataLike, "items">,
	pathForFile: (file: File) => string,
): ClipboardDiskFile[] {
	const out: ClipboardDiskFile[] = [];
	for (const item of Array.from(clipboardData.items)) {
		if (item.kind !== "file") continue;
		const file = item.getAsFile();
		if (!file) continue;
		const path = pathForFile(file);
		if (!path) continue;
		const isDirectory = typeof item.webkitGetAsEntry === "function" && item.webkitGetAsEntry()?.isDirectory === true;
		out.push({ file, path, name: file.name, isDirectory, sizeBytes: file.size });
	}
	return out;
}
