import type { FilePreviewItem } from "../store/file-preview-atoms";

/** 从图片地址或 alt 推导灯箱里显示的文件名。 */
export function imagePreviewItem(src: string, alt: string, fallbackName = "image"): FilePreviewItem {
	const inline = /^data:image\/([a-z0-9.+-]+);/i.exec(src);
	const fromUrl = inline ? undefined : src.split(/[?#]/)[0]?.split("/").pop();
	const base = alt.trim() || fallbackName;
	const name = fromUrl || `${base}.${inline?.[1] ?? "webp"}`;
	return { name, url: src, kind: "image" };
}
