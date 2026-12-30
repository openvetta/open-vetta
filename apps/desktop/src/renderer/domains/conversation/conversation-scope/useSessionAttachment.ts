import { resolveConversationScenario } from "@shared/lib/conversation-scenario";
import {
	activeSessionAtom,
	activeSessionStreamingAtom,
	adoptExistingSessionInputDraft,
	batchProjectsAtom,
	claimExistingSessionInputDraft,
	defaultConversationCwdAtom,
	pendingSessionOpenAtom,
	persistCurrentSessionInputDraft,
	projectsAtom,
} from "@shared/store/atoms";
import { setQueueForSessionAtom, setQueuePausedAtom } from "@shared/store/message-queue-atoms";
import { useStore } from "jotai";
import { useEffect, useRef, useState } from "react";
import type { ActiveSessionHandle } from "../hooks/session-manager-types";
import { useSessionEventController } from "../hooks/useSessionEventController";
import { fullHistoryToChat, setChatStreamOwner, turnStatsCache } from "../services/chat-service";
import { resolveSessionContextComposition } from "../services/context-composition-cache";
import {
	bindConversationFeed,
	dispatchConversationFeed,
	nextConversationHistoryRevision,
	resetConversationFeed,
} from "../services/conversation-feed-store";
import { applySessionHydrationStateAtom } from "../services/session-hydration-state";

export type SessionAttachmentStatus =
	| { readonly kind: "opening" }
	| { readonly kind: "ready" }
	| { readonly kind: "failed"; readonly message: string };

export interface SessionAttachmentTarget {
	readonly cwd: string;
	readonly sessionPath: string;
}

const OPENING: SessionAttachmentStatus = { kind: "opening" };

let attachmentSequence = 0;

/**
 * 把一个已有会话接进所在的对话 store：恢复 Runtime、历史、草稿和实时事件，卸载时收走。
 *
 * 与主会话的 `openSession` 不同，这里不导航、不改「上次打开的会话」，也不动主会话。
 * 恢复期间照样可以打字和发送，发出的消息会等 Runtime 就绪（见 getSessionRuntimeWhenReady）。
 */
export function useSessionAttachment({ cwd, sessionPath }: SessionAttachmentTarget) {
	const store = useStore();
	const [status, setStatus] = useState<SessionAttachmentStatus>(OPENING);
	const activeSessionRef = useRef<ActiveSessionHandle | null>(null);
	const { bumpSuggestionToken, createSessionEventHandler, resetEventBuffers } = useSessionEventController({
		activeSessionRef,
	});

	useEffect(() => {
		let disposed = false;
		let unsubscribe: (() => void) | null = null;
		attachmentSequence += 1;
		const interactionId = `attach-${attachmentSequence}`;

		const open = async (): Promise<void> => {
			const defaultConversationCwd = store.get(defaultConversationCwdAtom);
			const projectType = store.get(projectsAtom).find((project) => project.cwd === cwd)?.type;
			const batch =
				projectType === "batch" ||
				store
					.get(batchProjectsAtom)
					.some((project) => project.id === cwd || project.tasks.some((task) => task.sessionPath === sessionPath));
			const created = await window.vetta.session.create(
				{
					cwd,
					sessionPath,
					scenario: resolveConversationScenario({ cwd, defaultConversationCwd, batch, projectType }),
				},
				batch ? "other" : "conversation",
			);
			if (disposed) return;
			const runtimeId = created.sessionId;
			const path = created.sessionPath || sessionPath;
			bindConversationFeed(runtimeId, store);
			setChatStreamOwner(runtimeId, store);

			const state = await window.vetta.session.getState(runtimeId);
			if (disposed) return;
			const composition = resolveSessionContextComposition(path, state.contextComposition);
			store.set(applySessionHydrationStateAtom, {
				activeToolNames: state.activeToolNames,
				contextUsage: {
					percent: state.contextPercent,
					contextTokens: state.contextTokens ?? null,
					contextWindow: state.contextWindow,
					...(composition ? { composition } : {}),
				},
				executionMode: state.executionMode,
				lastTurnUsage: turnStatsCache.get(path) ?? null,
				modelSupportsImages: state.model?.input?.includes("image") ?? false,
				scenario: state.scenario,
				...(state.model ? { selectedModel: `${state.model.provider}/${state.model.id}` } : {}),
			});
			if (state.isStreaming) store.set(activeSessionStreamingAtom, true);
			const session = {
				cwd: created.cwd ?? cwd,
				sessionPath: path,
				runtimeId,
				parentSessionPath: state.parentSessionPath,
				parentEntryId: state.parentEntryId,
			};
			activeSessionRef.current = session;
			store.set(activeSessionAtom, session);
			claimExistingSessionInputDraft(path, sessionPath, store);

			const release = await window.vetta.session.attach(runtimeId, {
				onSnapshot: (snapshot) => {
					if (disposed) return;
					dispatchConversationFeed(
						{
							type: "feed.attached",
							runtimeId,
							items: fullHistoryToChat(snapshot.history),
							revision: nextConversationHistoryRevision(),
							...(snapshot.runningTurnId ? { runningTurnId: snapshot.runningTurnId } : {}),
						},
						store,
					);
				},
				onEvent: createSessionEventHandler(runtimeId),
			});
			if (disposed) {
				release();
				return;
			}
			unsubscribe = release;
			// 最后才放行等着的发送：订阅之前发出，回复的开头会丢。
			store.set(pendingSessionOpenAtom, null);
			setStatus({ kind: "ready" });

			const queue = await window.vetta.session.getQueueState(runtimeId);
			if (disposed) return;
			store.set(setQueueForSessionAtom, {
				runtimeId,
				items: queue.entries.map((entry) => ({
					id: entry.id,
					displayText: entry.displayText,
					behavior: entry.behavior,
					kind: entry.kind ?? "message",
				})),
			});
			store.set(setQueuePausedAtom, { runtimeId, paused: queue.paused });
		};

		setStatus(OPENING);
		store.set(pendingSessionOpenAtom, { cwd, sessionPath, interactionId });
		adoptExistingSessionInputDraft(sessionPath, store);
		void open().catch((error: unknown) => {
			if (disposed) return;
			console.error("[useSessionAttachment] attach failed:", error);
			// 已经订阅成功、只是队列没读到：对话照常可用。
			if (unsubscribe) return;
			activeSessionRef.current = null;
			setChatStreamOwner(null, store);
			store.set(activeSessionAtom, null);
			store.set(pendingSessionOpenAtom, null);
			setStatus({ kind: "failed", message: error instanceof Error ? error.message : String(error) });
		});

		return () => {
			disposed = true;
			unsubscribe?.();
			resetEventBuffers();
			persistCurrentSessionInputDraft(store);
			resetConversationFeed(store);
			activeSessionRef.current = null;
			setChatStreamOwner(null, store);
			store.set(activeSessionStreamingAtom, false);
			store.set(activeSessionAtom, null);
			store.set(pendingSessionOpenAtom, null);
		};
	}, [createSessionEventHandler, cwd, resetEventBuffers, sessionPath, store]);

	return { status, bumpSuggestionToken };
}
