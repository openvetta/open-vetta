import { activeInputDraftKeyAtom, activeSessionAtom, confirmDialogAtom, isCompactingAtom } from "@shared/store/atoms";
import {
	getQueueForSession,
	getStashedRecalledForSession,
	isQueuePausedForSession,
	messageQueueBySessionAtom,
	messageQueuePausedBySessionAtom,
	type RecalledComposerDraft,
	type StashedRecalledMessage,
	setQueueForSessionAtom,
	setStashedRecalledForSessionAtom,
	stashedRecalledBySessionAtom,
} from "@shared/store/message-queue-atoms";
import type { QueueCardItem, QueueCardPausedBanner, QueueCardViewLabels } from "@vetta-org/theme-ui/chat";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { useCallback, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
	applyRecalledDraftToComposer,
	buildRecalledComposerDraft,
	composerDraftChangedSince,
	composerDraftSnapshot,
	composerHasDraft,
	saveRecalledDraftToSession,
} from "../services/queue-recall";

export interface QueueCardModel {
	items: QueueCardItem[];
	labels: QueueCardViewLabels;
	onReorder: (orderedIds: readonly string[]) => void;
	onEdit: (id: string) => void;
	onRemove: (id: string) => void;
	paused: QueueCardPausedBanner | undefined;
}

interface RecallOriginScope {
	readonly runtimeId: string;
	readonly hadActiveSession: boolean;
	readonly originDraftKey: string;
}

function captureRecallOriginScope(runtimeId: string, store: ReturnType<typeof useStore>): RecallOriginScope | null {
	const originSession = store.get(activeSessionAtom);
	if (originSession && originSession.runtimeId !== runtimeId) return null;
	return {
		runtimeId,
		hadActiveSession: originSession !== null,
		originDraftKey: originSession?.sessionPath ?? store.get(activeInputDraftKeyAtom) ?? "",
	};
}

function isWithinRecallOriginScope(scope: RecallOriginScope, store: ReturnType<typeof useStore>): boolean {
	const currentSession = store.get(activeSessionAtom);
	if (scope.hadActiveSession && currentSession === null) return false;
	if (currentSession !== null && currentSession.runtimeId !== scope.runtimeId) return false;
	const currentDraftKey = store.get(activeInputDraftKeyAtom);
	if (scope.originDraftKey) {
		return currentDraftKey === null || currentDraftKey === scope.originDraftKey;
	}
	return currentDraftKey === null;
}

/**
 * 队列抽屉数据模型。队列属主在主进程 kernel（ADR-0060）：本地 atom 只是镜像，
 * 增删排序与撤回修改全部走 IPC；镜像同时做乐观更新，等 queue.changed 回流校正。
 */
export function useQueueCardModel(runtimeId: string): QueueCardModel {
	const { t } = useTranslation("chat");
	const store = useStore();
	const queueMap = useAtomValue(messageQueueBySessionAtom);
	const stashedMap = useAtomValue(stashedRecalledBySessionAtom);
	const setQueue = useSetAtom(setQueueForSessionAtom);
	const setStashedForSession = useSetAtom(setStashedRecalledForSessionAtom);
	const setConfirmDialog = useSetAtom(confirmDialogAtom);
	const fullItems = getQueueForSession(queueMap, runtimeId);
	const stashedItems = getStashedRecalledForSession(stashedMap, runtimeId);
	const isCompacting = useAtomValue(isCompactingAtom);
	// 单飞锁：同一会话一次只允许一条撤回在途，避免连续点两条不同消息互相覆盖。
	const recallingRef = useRef(false);

	const items = useMemo<QueueCardItem[]>(() => {
		const compactionIndex = fullItems.findIndex((item) => item.kind === "context_compaction");
		const kernelIds = new Set(fullItems.map((item) => item.id));
		const kernelRows: QueueCardItem[] = fullItems.map((item, index) => ({
			id: item.id,
			kind: item.kind,
			displayText: item.kind === "context_compaction" ? t("inputBar.drawer.contextCompaction") : item.displayText,
			canSendNow: item.kind === "message" && !isCompacting && (compactionIndex < 0 || index < compactionIndex),
		}));
		const stashedRows: QueueCardItem[] = stashedItems
			.filter((item) => !kernelIds.has(item.id))
			.map((item) => ({
				id: item.id,
				kind: "message",
				displayText: item.displayText,
				canSendNow: false,
			}));
		return stashedRows.length === 0 ? kernelRows : [...kernelRows, ...stashedRows];
	}, [fullItems, isCompacting, stashedItems, t]);

	const onReorder = useCallback(
		(orderedIds: readonly string[]) => {
			const kernelById = new Map(fullItems.map((item) => [item.id, item]));
			const kernelOrderedIds = orderedIds.filter((id) => kernelById.has(id));
			if (kernelOrderedIds.length > 0 || fullItems.length > 0) {
				const next = kernelOrderedIds.map((id) => kernelById.get(id)).filter((item) => item !== undefined);
				setQueue({ runtimeId, items: next });
				void window.vetta.session.reorderQueuedMessages(runtimeId, kernelOrderedIds).catch((err) => {
					console.warn("[useQueueCardModel] reorder failed", err);
				});
			}
			if (stashedItems.length > 0) {
				const stashedById = new Map(stashedItems.map((item) => [item.id, item]));
				const nextStashed = orderedIds.map((id) => stashedById.get(id)).filter((item) => item !== undefined);
				setStashedForSession({ runtimeId, items: nextStashed });
			}
		},
		[fullItems, runtimeId, setQueue, setStashedForSession, stashedItems],
	);

	const onRemove = useCallback(
		(id: string) => {
			if (stashedItems.some((item) => item.id === id)) {
				setStashedForSession({ runtimeId, items: stashedItems.filter((item) => item.id !== id) });
				return;
			}
			setQueue({ runtimeId, items: fullItems.filter((item) => item.id !== id) });
			void window.vetta.session.removeQueuedMessage(runtimeId, id).catch((err) => {
				console.warn("[useQueueCardModel] remove failed", err);
			});
		},
		[fullItems, runtimeId, setQueue, setStashedForSession, stashedItems],
	);

	const stashRecalledDraft = useCallback(
		(id: string, displayText: string, draft: RecalledComposerDraft) => {
			const latest = getStashedRecalledForSession(store.get(stashedRecalledBySessionAtom), runtimeId).filter(
				(item) => item.id !== id,
			);
			setStashedForSession({
				runtimeId,
				items: [...latest, { id, displayText, draft }],
			});
		},
		[runtimeId, setStashedForSession, store],
	);

	const performRecall = useCallback(
		async (id: string, originScope: RecallOriginScope) => {
			if (recallingRef.current) return;
			const originDisplayText =
				getQueueForSession(store.get(messageQueueBySessionAtom), runtimeId).find((item) => item.id === id)
					?.displayText ?? "";
			const beforeSnapshot = composerDraftSnapshot(store);
			recallingRef.current = true;
			try {
				const recalled = await window.vetta.session.recallQueuedMessage(runtimeId, id);
				if (!recalled) return;
				const latestQueue = getQueueForSession(store.get(messageQueueBySessionAtom), runtimeId);
				setQueue({ runtimeId, items: latestQueue.filter((item) => item.id !== id) });
				const draft = buildRecalledComposerDraft(runtimeId, recalled, store);

				if (!isWithinRecallOriginScope(originScope, store)) {
					// 用户已在 IPC 飞行期间切走会话（含新建会话页）：不污染新界面输入框，保存到原会话草稿桶。
					saveRecalledDraftToSession(originScope.originDraftKey, draft, store);
					return;
				}
				if (composerDraftChangedSince(beforeSnapshot, store) && composerHasDraft(store)) {
					// IPC 飞行期间用户在输入框新敲了内容：不静默覆盖，弹确认框让用户决定；
					// 若用户取消/Esc，将已撤回内容暂存到抽屉可恢复条目，防止消息丢失。
					setConfirmDialog({
						title: t("messageList.edit.overwriteDraftTitle"),
						message: t("inputBar.drawer.queueEditOverwriteBody"),
						confirmLabel: t("messageList.edit.overwriteDraftConfirm"),
						cancelLabel: t("messageList.interrupt.cancel"),
						onConfirm: () => {
							if (!isWithinRecallOriginScope(originScope, store)) {
								saveRecalledDraftToSession(originScope.originDraftKey, draft, store);
								return;
							}
							applyRecalledDraftToComposer(draft, store);
						},
						onCancel: () => {
							stashRecalledDraft(recalled.id, originDisplayText || draft.text || recalled.text, draft);
						},
					});
					return;
				}
				applyRecalledDraftToComposer(draft, store);
			} catch (err) {
				console.warn("[useQueueCardModel] recall failed", err);
			} finally {
				recallingRef.current = false;
			}
		},
		[runtimeId, setConfirmDialog, setQueue, stashRecalledDraft, store, t],
	);

	const applyOrSaveStashed = useCallback(
		(stashed: StashedRecalledMessage, originScope: RecallOriginScope) => {
			const latest = getStashedRecalledForSession(store.get(stashedRecalledBySessionAtom), runtimeId).filter(
				(item) => item.id !== stashed.id,
			);
			setStashedForSession({ runtimeId, items: latest });
			if (!isWithinRecallOriginScope(originScope, store)) {
				saveRecalledDraftToSession(originScope.originDraftKey, stashed.draft, store);
				return;
			}
			applyRecalledDraftToComposer(stashed.draft, store);
		},
		[runtimeId, setStashedForSession, store],
	);

	const onEdit = useCallback(
		(id: string) => {
			if (recallingRef.current) return;
			const originScope = captureRecallOriginScope(runtimeId, store);
			if (!originScope) return;
			const stashed = stashedItems.find((item) => item.id === id);
			if (stashed) {
				if (composerHasDraft(store)) {
					setConfirmDialog({
						title: t("messageList.edit.overwriteDraftTitle"),
						message: t("inputBar.drawer.queueEditOverwriteBody"),
						confirmLabel: t("messageList.edit.overwriteDraftConfirm"),
						cancelLabel: t("messageList.interrupt.cancel"),
						onConfirm: () => applyOrSaveStashed(stashed, originScope),
					});
					return;
				}
				applyOrSaveStashed(stashed, originScope);
				return;
			}
			const start = (): void => {
				if (!isWithinRecallOriginScope(originScope, store)) return;
				void performRecall(id, originScope);
			};
			if (composerHasDraft(store)) {
				setConfirmDialog({
					title: t("messageList.edit.overwriteDraftTitle"),
					message: t("inputBar.drawer.queueEditOverwriteBody"),
					confirmLabel: t("messageList.edit.overwriteDraftConfirm"),
					cancelLabel: t("messageList.interrupt.cancel"),
					onConfirm: start,
				});
				return;
			}
			start();
		},
		[applyOrSaveStashed, performRecall, runtimeId, setConfirmDialog, stashedItems, store, t],
	);

	const labels = useMemo<QueueCardViewLabels>(
		() => ({
			empty: t("inputBar.drawer.queueEmpty"),
			sendNow: t("inputBar.drawer.queueSendNow"),
			edit: t("inputBar.drawer.queueEdit"),
			delete: t("inputBar.drawer.queueDelete"),
		}),
		[t],
	);

	const pausedMap = useAtomValue(messageQueuePausedBySessionAtom);
	const isPaused = isQueuePausedForSession(pausedMap, runtimeId);
	const paused = useMemo<QueueCardPausedBanner | undefined>(
		() =>
			isPaused
				? {
						label: t("inputBar.drawer.queuePaused"),
						resumeLabel: t("inputBar.drawer.queueResume"),
						onResume: () => {
							void window.vetta.session.resumeQueue(runtimeId).catch((err) => {
								console.warn("[useQueueCardModel] resumeQueue failed", err);
							});
						},
					}
				: undefined,
		[isPaused, runtimeId, t],
	);

	return { items, labels, onReorder, onEdit, onRemove, paused };
}
