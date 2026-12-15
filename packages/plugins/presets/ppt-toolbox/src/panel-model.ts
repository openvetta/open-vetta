import type { PluginFsEntry } from "@vetta-org/plugin-sdk";
import { baseName, hasPptxExtension } from "./pptx/paths";

/**
 * 面板里的纯逻辑：目录条目 → 可见文件列表、尺寸与时间格式化、预览引用。
 * 与 React 无关，因此可以在 Node 里直接测，不需要挂载组件。
 */

export interface PptxFile {
	name: string;
	path: string;
	size: number;
	modifiedAt: number;
}

/**
 * 只认当前工作目录下的 .pptx（浅层扫描）：演示文稿几乎总在用户看得见的位置，
 * 为一个列表递归遍历整个仓库不值当，也会在大型 monorepo 里把面板拖住。
 * 按修改时间倒序——刚生成的那份排第一，正好是用户最想点的。
 */
export function pickPptxFiles(entries: readonly PluginFsEntry[]): PptxFile[] {
	return entries
		.filter((entry) => !entry.isDirectory && hasPptxExtension(entry.name))
		.sort((left, right) => (right.modifiedAt || 0) - (left.modifiedAt || 0) || left.name.localeCompare(right.name))
		.map((entry) => ({ name: entry.name, path: entry.path, size: entry.size, modifiedAt: entry.modifiedAt }));
}

export function formatSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 时间戳按界面语言格式化；无效值返回空串，避免列表里出现 `Invalid Date`。 */
export function formatModified(timestamp: number, locale?: string): string {
	if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
	const date = new Date(timestamp);
	if (Number.isNaN(date.getTime())) return "";
	return locale ? date.toLocaleDateString(locale) : date.toLocaleDateString();
}

/** 预览用的文件引用：宿主按 name 的扩展名挑预览器，缺 name 会退化到 mime，所以这里补齐。 */
export function previewRef(path: string): { path: string; name: string } {
	return { path, name: baseName(path) };
}
