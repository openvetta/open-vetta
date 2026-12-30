import type { BrowserCapture } from "../../../shared/browser-capture";
import type { MessageNote } from "../../../shared/message-notes";
import { browserCapturesAtom } from "./browser-capture-atoms";
import { messageNoteEditorAtom, messageNotesAtom } from "./message-note-atoms";
import { selectedSpaceAtom } from "./spaces";
/**
 * 按作用域隔离的输入草稿 + 已发送历史。
 *
 * 工作集（inputValue / appshot）仍是全局 atom——同一时刻只有一个
 * InputBar。本模块在「切换作用域」时把当前工作集落入 map、再灌入目标作用域草稿，
 * 避免新会话写到一半去看别的会话回来内容丢失，也避免草稿串到别的会话。
 *
 * 作用域 key：
 * - 已有会话：`sessionPath`（与 input-action 持久化一致）
 * - 新会话页：`new:${cwd}`（尚无 sessionPath）
 *
 * 各函数的 `store` 是输入框所在对话的 store（组件里用 `useStore()` 取），缺省为应用的默认 store。
 *
 * 仅内存：跨进程/刷新不恢复。附件路径与 token 在长会话间足够用，不必进 localStorage。
 */

import { deriveAttachments, type InputSegment, parseInputSegments } from "@shared/lib/input-tokens";
import { pathBasename } from "@shared/lib/utils";
import { atom, getDefaultStore } from "jotai";
import {
	type AppshotAttachment,
	type AttachedImage,
	appshotAttachmentAtom,
	attachedImagesAtom,
	inputSegmentsAtom,
	inputValueAtom,
	type MentionedFile,
	mentionedFilesAtom,
} from "./chat-atoms";
import {
	appendInputHistoryEntry,
	isSessionInputDraftEmpty,
	newSessionInputDraftKey as newSessionInputDraftKeyImpl,
} from "./session-input-draft-logic";

export {
	appendInputHistoryEntry,
	INPUT_HISTORY_MAX,
	isSessionInputDraftEmpty,
	newSessionInputDraftKey,
} from "./session-input-draft-logic";

type JotaiStore = ReturnType<typeof getDefaultStore>;

export interface SessionInputDraft {
	captures?: BrowserCapture[];
	notes?: MessageNote[];
	attachedImages?: AttachedImage[];
	text: string;
	/** Structured editor snapshot; absent on legacy/programmatic text-only drafts. */
	segments?: InputSegment[];
	appshot: AppshotAttachment | null;
}

/** sessionPath 或 `new:${cwd}` → 未发送草稿。 */
const sessionInputDraftMapBaseAtom = atom<Record<string, SessionInputDraft>>({});

/** sessionPath 或 `new:${cwd}` → 已发送文本（旧→新）。 */
const sessionInputHistoryMapBaseAtom = atom<Record<string, string[]>>({});

/**
 * 当前工作集归属的草稿作用域。
 * null = 尚未绑定（启动瞬间）；切换会话 / 进新会话页时更新。
 */
export const activeInputDraftKeyAtom = atom<string | null>(null);

export const sessionInputDraftMapAtom = atom(
	(get) => get(sessionInputDraftMapBaseAtom),
	(_get, set, next: Record<string, SessionInputDraft>) => {
		set(sessionInputDraftMapBaseAtom, next);
	},
);

export const sessionInputHistoryMapAtom = atom(
	(get) => get(sessionInputHistoryMapBaseAtom),
	(_get, set, next: Record<string, string[]>) => {
		set(sessionInputHistoryMapBaseAtom, next);
	},
);

export function emptySessionInputDraft(): SessionInputDraft {
	return { text: "", segments: [], appshot: null };
}

export function captureSessionInputDraft(store: JotaiStore = getDefaultStore()): SessionInputDraft {
	return {
		text: store.get(inputValueAtom),
		captures: store.get(browserCapturesAtom),
		notes: store.get(messageNotesAtom),
		attachedImages: store.get(attachedImagesAtom),
		segments: store.get(inputSegmentsAtom),
		appshot: store.get(appshotAttachmentAtom),
	};
}

export function applySessionInputDraft(draft: SessionInputDraft, store: JotaiStore = getDefaultStore()): void {
	store.set(browserCapturesAtom, draft.captures ?? []);
	store.set(messageNotesAtom, draft.notes ?? []);
	store.set(inputSegmentsAtom, draft.segments ?? parseInputSegments(draft.text).segments);
	store.set(inputValueAtom, draft.text);
	store.set(appshotAttachmentAtom, draft.appshot);
	// 落盘失败等路径会保留内联图片，随草稿按作用域恢复（旧草稿无此字段时清空）。
	store.set(attachedImagesAtom, draft.attachedImages ? draft.attachedImages.slice() : []);
	// 无编辑器时也要从文本还原 @ 文件，避免发送链路读到上一会话残留。
	const sourceSegments = draft.segments ?? parseInputSegments(draft.text).segments;
	const files: MentionedFile[] = deriveAttachments(sourceSegments).map((attachment) => ({
		path: attachment.path,
		name: pathBasename(attachment.path),
		isDirectory: attachment.kind === "directory",
	}));
	store.set(mentionedFilesAtom, files);
}

/** 写入 map；空草稿删键，避免 map 无限膨胀。 */
export function persistSessionInputDraft(
	key: string,
	draft: SessionInputDraft,
	store: JotaiStore = getDefaultStore(),
): void {
	if (!key) return;
	const prev = store.get(sessionInputDraftMapAtom);
	if (isSessionInputDraftEmpty(draft)) {
		if (!(key in prev)) return;
		const next = { ...prev };
		delete next[key];
		store.set(sessionInputDraftMapAtom, next);
		return;
	}
	const existing = prev[key];
	if (
		existing &&
		existing.captures === draft.captures &&
		existing.notes === draft.notes &&
		existing.attachedImages === draft.attachedImages &&
		existing.text === draft.text &&
		existing.segments === draft.segments &&
		existing.appshot === draft.appshot
	) {
		return;
	}
	store.set(sessionInputDraftMapAtom, { ...prev, [key]: draft });
}

export function loadSessionInputDraft(key: string, store: JotaiStore = getDefaultStore()): SessionInputDraft {
	if (!key) return emptySessionInputDraft();
	return store.get(sessionInputDraftMapAtom)[key] ?? emptySessionInputDraft();
}

/** 把当前工作集落到 active key（key 为空则 no-op）。 */
export function persistCurrentSessionInputDraft(store: JotaiStore = getDefaultStore()): void {
	const key = store.get(activeInputDraftKeyAtom);
	if (!key) return;
	persistSessionInputDraft(key, captureSessionInputDraft(store), store);
}

/**
 * 切换草稿作用域：先落盘当前，再装入目标（无则空）。
 * 同 key 不重复装载，避免无谓重写编辑器。
 */
export function switchSessionInputDraftScope(nextKey: string | null, store: JotaiStore = getDefaultStore()): void {
	const prevKey = store.get(activeInputDraftKeyAtom);
	if (prevKey === nextKey) return;

	if (prevKey) {
		persistSessionInputDraft(prevKey, captureSessionInputDraft(store), store);
	}

	if (nextKey) {
		applySessionInputDraft(loadSessionInputDraft(nextKey, store), store);
	} else {
		applySessionInputDraft(emptySessionInputDraft(), store);
	}

	// 开着的批注小窗属于上一个作用域；发送清空草稿不走这里，不会关掉正在写的批注。
	store.set(messageNoteEditorAtom, null);
	store.set(activeInputDraftKeyAtom, nextKey);
}

/**
 * 打开「已有」会话：落盘当前工作集，装入目标 sessionPath 草稿。
 * sessionPath 为空时只落盘、不换 key（early open 尚未解析出路径）。
 */
export function adoptExistingSessionInputDraft(sessionPath: string, store: JotaiStore = getDefaultStore()): void {
	if (!sessionPath) {
		persistCurrentSessionInputDraft(store);
		return;
	}
	switchSessionInputDraftScope(sessionPath, store);
}

/**
 * Re-keys the already visible draft after Main canonicalizes an imported or
 * legacy Session path. Unlike a normal scope switch, it keeps the current
 * working set because both paths identify the same user-visible session.
 */
export function claimExistingSessionInputDraft(
	sessionPath: string,
	sourceSessionPath: string,
	store: JotaiStore = getDefaultStore(),
): void {
	if (!sessionPath || sessionPath === sourceSessionPath) return;
	const draft = captureSessionInputDraft(store);
	persistSessionInputDraft(sessionPath, draft, store);
	store.set(activeInputDraftKeyAtom, sessionPath);
	const map = store.get(sessionInputDraftMapAtom);
	if (sourceSessionPath in map) {
		const next = { ...map };
		delete next[sourceSessionPath];
		store.set(sessionInputDraftMapAtom, next);
	}
}

/**
 * 新建会话首条落地真实 path：工作集保留给随后的 sendMessage，
 * 只改归属 key，并丢掉 `new:${cwd}` 上的挂起草稿（已迁到真实 path）。
 */
export function claimNewSessionInputDraft(
	sessionPath: string,
	newSessionKey: string | null,
	store: JotaiStore = getDefaultStore(),
): void {
	if (!sessionPath) return;
	// 落盘一次当前工作集到旧 key（通常是 new:cwd），再挂到真实 path。
	const prevKey = store.get(activeInputDraftKeyAtom);
	if (prevKey) {
		persistSessionInputDraft(prevKey, captureSessionInputDraft(store), store);
	}
	// 把当前内容也记到真实 path，发送清空后 path 下为空。
	persistSessionInputDraft(sessionPath, captureSessionInputDraft(store), store);
	store.set(activeInputDraftKeyAtom, sessionPath);

	if (newSessionKey && newSessionKey !== sessionPath) {
		const map = store.get(sessionInputDraftMapAtom);
		if (newSessionKey in map) {
			const next = { ...map };
			delete next[newSessionKey];
			store.set(sessionInputDraftMapAtom, next);
		}
	}
}

/**
 * 预置某个 cwd 的新会话草稿（插件 `navigation.open({ target: "new-session", draft })`）。
 *
 * 必须在导航之前写：新会话页挂载时会用 `switchSessionInputDraftScope` 装入该 cwd 的
 * 草稿，先写好这里，页面恢复出来的就是这份预置内容；反过来「先跳转再写 inputValue」
 * 会被那次恢复覆盖。用户已在该 cwd 的新会话页上时作用域不会再切，所以这里同步应用一次。
 */
export function prefillNewSessionInputDraft(cwd: string, text: string, store: JotaiStore = getDefaultStore()): void {
	const key = newSessionInputDraftKeyImpl(cwd, store.get(selectedSpaceAtom));
	const draft: SessionInputDraft = {
		...loadSessionInputDraft(key, store),
		text,
		segments: parseInputSegments(text).segments,
	};
	persistSessionInputDraft(key, draft, store);
	if (store.get(activeInputDraftKeyAtom) === key) applySessionInputDraft(draft, store);
}

/** 发送成功后：清空工作集 + 当前 key 的 map 条目。 */
export function clearCurrentSessionInputDraft(store: JotaiStore = getDefaultStore()): void {
	const key = store.get(activeInputDraftKeyAtom);
	applySessionInputDraft(emptySessionInputDraft(), store);
	if (key) {
		persistSessionInputDraft(key, emptySessionInputDraft(), store);
	}
}

// ─── 已发送历史（↑ / ↓） ───────────────────────────────────────────

export function getSessionInputHistory(
	key: string | null | undefined,
	store: JotaiStore = getDefaultStore(),
): string[] {
	if (!key) return [];
	return store.get(sessionInputHistoryMapAtom)[key] ?? [];
}

export function pushSessionInputHistory(
	key: string | null | undefined,
	text: string,
	store: JotaiStore = getDefaultStore(),
): void {
	if (!key) return;
	const trimmed = text.trim();
	if (!trimmed) return;
	const map = store.get(sessionInputHistoryMapAtom);
	const prev = map[key] ?? [];
	const next = appendInputHistoryEntry(prev, trimmed);
	if (next.length === prev.length && next.every((item, i) => item === prev[i])) return;
	store.set(sessionInputHistoryMapAtom, { ...map, [key]: next });
}

/**
 * 发送后推历史并清草稿。override 发送（建议气泡等）不碰草稿/历史。
 */
export function recordSentInputAndClearDraft(text: string, store: JotaiStore = getDefaultStore()): void {
	const key = store.get(activeInputDraftKeyAtom);
	pushSessionInputHistory(key, text, store);
	clearCurrentSessionInputDraft(store);
}
