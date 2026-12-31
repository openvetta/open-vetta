import { atom } from "jotai";
import {
	ACTIVITY_PANEL_DEFAULT_WIDTH,
	ACTIVITY_PANEL_PREVIEW_MIN_WIDTH,
	activityPanelWidthAtom,
	activityPanelWidthTabAtom,
	setActivityTabTransientWidthAtom,
	widenActivityTabForPreviewAtom,
} from "./activity-atoms";
import { sidebarWidthAtom } from "./project-atoms";

export type FilePreviewKind = "image" | "file";

export interface FilePreviewItem {
	/** 显示文件名（含扩展名） */
	name: string;
	/** 远程地址（聊天/流转附件入口使用），与 path 二选一 */
	url?: string;
	/** 本地文件绝对路径（文件树入口使用），与 url 二选一 */
	path?: string;
	/** 类型推断（旧字段，作为可选 hint 保留；分发逻辑改由扩展名决定） */
	kind?: FilePreviewKind;
	/** mime（可选） */
	mime?: string;
	/** 字节数（可选，文件下载详情显示） */
	size?: number;
}

export interface FilePreviewContext {
	items: FilePreviewItem[];
	index: number;
}

/** 用户每放行一次范围外的预览就加一，让已经读取失败的预览重新读取。 */
export const previewConsentRevisionAtom = atom(0);

const filePreviewContextAtom = atom<FilePreviewContext | null>(null);

/**
 * 全局文件预览入口 atom。
 *
 * 写入兼容两种形态，方便旧调用方无需迁移：
 * - 单 item：自动包成只含一个元素的 context
 * - context：直接使用，可在 Dialog 内通过上一个/下一个切换
 *
 * 读取始终返回当前选中的 item。需要切换上下文请使用
 * {@link filePreviewIndexAtom}。
 */
export const filePreviewAtom = atom(
	(get) => {
		const ctx = get(filePreviewContextAtom);
		return ctx ? (ctx.items[ctx.index] ?? null) : null;
	},
	(_get, set, value: FilePreviewItem | FilePreviewContext | null) => {
		if (value === null) {
			set(filePreviewContextAtom, null);
			return;
		}
		if ("items" in value) {
			set(filePreviewContextAtom, value);
			return;
		}
		set(filePreviewContextAtom, { items: [value], index: 0 });
	},
);

/** 当前预览上下文（包含 items + index），用于 Dialog 内的切换。 */
export const filePreviewContextReadonlyAtom = atom(
	(get) => get(filePreviewContextAtom),
	(get, set, ctx: FilePreviewContext | null | ((prev: FilePreviewContext | null) => FilePreviewContext | null)) =>
		set(filePreviewContextAtom, typeof ctx === "function" ? ctx(get(filePreviewContextAtom)) : ctx),
);

/**
 * 内嵌（活动面板内）文件预览上下文。
 *
 * 与全局 Dialog 形态的 {@link filePreviewAtom} 区分：当此 atom 非空时，
 * 文件预览以"侧栏内分屏"的方式显示，而不是弹出 Dialog。
 * 文件树（FilesPanel）走这条路径；聊天附件等其他入口仍走 Dialog。
 */
const inlineFilePreviewContextAtom = atom<FilePreviewContext | null>(null);

export const inlineFilePreviewAtom = atom(
	(get) => {
		const ctx = get(inlineFilePreviewContextAtom);
		return ctx ? (ctx.items[ctx.index] ?? null) : null;
	},
	(_get, set, value: FilePreviewItem | FilePreviewContext | null) => {
		if (value === null) {
			set(inlineFilePreviewContextAtom, null);
			return;
		}
		if ("items" in value) {
			set(inlineFilePreviewContextAtom, value);
			return;
		}
		set(inlineFilePreviewContextAtom, { items: [value], index: 0 });
	},
);

export const inlineFilePreviewContextReadonlyAtom = atom(
	(get) => get(inlineFilePreviewContextAtom),
	(_get, set, ctx: FilePreviewContext | null) => set(inlineFilePreviewContextAtom, ctx),
);

/** 内嵌预览所在的标签卡。 */
const FILE_TAB_KEY = "file";

/**
 * 主动点开文件预览：把文件卡撑到适中的临时宽度，再写入预览上下文。
 * 文件树点击 / 聊天附件卡片等「显式」入口走这里——会把面板拉宽以展示预览，但尽量不挤掉侧边栏。
 * 临时宽度只属于文件卡、不落盘，不会改用户给面板定的宽度。
 */
export const openInlineFilePreviewAtom = atom(null, (get, set, value: FilePreviewItem | FilePreviewContext) => {
	set(widenActivityTabForPreviewAtom, { tab: FILE_TAB_KEY, sidebarWidth: get(sidebarWidthAtom) });
	set(inlineFilePreviewAtom, value);
});

/** 内嵌预览旁的目录树是否收起；预览关闭后由文件卡复位。 */
export const inlineFilePreviewTreeCollapsedAtom = atom(false);

/**
 * 从对话里呼出文件预览：用户要看的是这个文件，目录树默认收起。
 * 预览已经开着时不动目录树，保留用户当下的展开 / 收起选择。
 */
export const openInlineFilePreviewFromChatAtom = atom(null, (get, set, value: FilePreviewItem) => {
	if (get(inlineFilePreviewContextAtom) === null) set(inlineFilePreviewTreeCollapsedAtom, true);
	set(openInlineFilePreviewAtom, value);
});

/**
 * 关闭内嵌预览：清空预览上下文，撤掉文件卡的临时宽度（面板自然回到点开前的宽度）。
 * 关闭按钮、切走文件 tab、切换 session 都走这里，保证不残留「拉宽」形态。
 */
export const closeInlineFilePreviewAtom = atom(null, (get, set) => {
	const hadPreview = get(inlineFilePreviewContextAtom) !== null;
	set(inlineFilePreviewAtom, null);
	set(setActivityTabTransientWidthAtom, { tab: FILE_TAB_KEY, width: null });
	if (!hadPreview || get(activityPanelWidthTabAtom) !== FILE_TAB_KEY) return;
	// 用户自己把面板拖到了阈值以上：关掉后「宽度驱动」会立刻又自动选中第一个文件，
	// 只能收回默认宽度（与旧行为一致）。
	if (get(activityPanelWidthAtom) >= ACTIVITY_PANEL_PREVIEW_MIN_WIDTH) {
		set(activityPanelWidthAtom, ACTIVITY_PANEL_DEFAULT_WIDTH);
	}
});
