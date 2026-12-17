import type { HistoryEntry } from "@vetta/runtime-core";
import { diffHistory, type HistoryPatch } from "@vetta/runtime-core/conversation";

export interface SessionHistoryViewerOptions {
	/** 读出会话的当前历史；未变的条目沿用上一次的对象时，推送的只是变化部分。 */
	readonly read: (path: string) => Promise<{ history: HistoryEntry[] }>;
	/** 监听会话文件，文件不存在时直接抛错。 */
	readonly watch: (path: string, onChange: () => void) => { close(): void };
	readonly send: (patch: HistoryPatch) => void;
	/** 一次写入常触发好几次变化通知，合并到这个间隔之后再读。 */
	readonly debounceMs?: number;
}

export interface SessionHistoryViewer {
	/** 订阅时的整份历史，即 `start` 为 0 的变化。 */
	readonly initial: HistoryPatch;
	close(): void;
}

const DEFAULT_DEBOUNCE_MS = 80;

/**
 * 只读查看一个会话文件：先整份读出，之后文件每次变化只推送变化的部分（追加的条目，
 * 或从改写处开始的尾部）。推送量只与变化有关，不随记录长度增长。
 *
 * 读取一次只跑一个，期间到来的变化排在其后；关闭后不再读取，也不再推送。
 */
export async function openSessionHistoryViewer(
	path: string,
	options: SessionHistoryViewerOptions,
): Promise<SessionHistoryViewer> {
	let closed = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let known: readonly HistoryEntry[] = [];
	let reading: Promise<void> = Promise.resolve();

	const refresh = async () => {
		if (closed) return;
		try {
			const { history } = await options.read(path);
			if (closed) return;
			const patch = diffHistory(known, history);
			if (!patch) return;
			known = history;
			options.send(patch);
		} catch {
			// 文件可能在两次通知之间被删除，等下一次变化。
		}
	};
	// 先开始监听再读：初次读取期间发生的写入，排在它之后补读，不会漏。
	const watcher = options.watch(path, () => {
		if (closed || timer) return;
		timer = setTimeout(() => {
			timer = undefined;
			reading = reading.then(refresh);
		}, options.debounceMs ?? DEFAULT_DEBOUNCE_MS);
	});
	const close = () => {
		closed = true;
		if (timer) clearTimeout(timer);
		watcher.close();
	};

	const initial = options.read(path).then(({ history }) => {
		known = history;
		return history;
	});
	reading = initial.then(
		() => undefined,
		() => undefined,
	);
	try {
		return { initial: { start: 0, entries: await initial }, close };
	} catch (error) {
		close();
		throw error;
	}
}
