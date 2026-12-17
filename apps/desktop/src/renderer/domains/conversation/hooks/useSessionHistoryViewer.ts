import type { ChatConversationItem } from "@shared/store/atoms";
import { useEffect, useState } from "react";
import { createHistoryChatProjector } from "../services/history-chat-projector";

export interface SessionHistoryViewerState {
	readonly messages: ChatConversationItem[];
	/** 打开失败的原因；会话文件可能还没写出来。 */
	readonly error: string | undefined;
}

const EMPTY: SessionHistoryViewerState = { messages: [], error: undefined };

/**
 * 只读跟随一个会话文件：主进程只推送变化的部分，这里只转换新增的条目，
 * 没变的消息保持同一个对象，列表不会整份重画。
 */
export function useSessionHistoryViewer(path: string | undefined): SessionHistoryViewerState {
	const [state, setState] = useState<SessionHistoryViewerState>(EMPTY);

	useEffect(() => {
		setState(EMPTY);
		if (!path) return;
		let cancelled = false;
		let unsubscribe: (() => void) | undefined;
		const projector = createHistoryChatProjector();

		window.vetta.session
			.subscribeViewer(path, (patch) => {
				if (!cancelled) setState({ messages: projector.apply(patch), error: undefined });
			})
			.then(
				(stop) => {
					if (cancelled) stop();
					else unsubscribe = stop;
				},
				(error: unknown) => {
					if (!cancelled)
						setState({ messages: [], error: error instanceof Error ? error.message : String(error) });
				},
			);

		return () => {
			cancelled = true;
			unsubscribe?.();
		};
	}, [path]);

	return state;
}
