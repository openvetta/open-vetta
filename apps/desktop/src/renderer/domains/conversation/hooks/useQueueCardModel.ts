import { activeInputDraftKeyAtom, activeSessionAtom, confirmDialogAtom, isCompactingAtom } from "@shared/store/atoms";
import {
	getQueueForSession,
	isQueuePausedForSession,
	messageQueueBySessionAtom,
	messageQueuePausedBySessionAtom,
	setQueueForSessionAtom,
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

/**
 * 队列抽屉数据模型。队列属主在主进程 kernel（ADR-0060）：本地 atom 只是镜像，
 * 增删排序与撤回修改全部走 IPC；镜像同时做乐观更新，等 queue.changed 回流校正。
 */
export function useQueueCardModel(runtimeId: string): QueueCardModel {
	const { t } = useTranslation("chat");
	const store = useStore();
	const queueMap = useAtomValue(messageQueueBySessionAtom);
	const setQueue = useSetAtom(setQueueForSessionAtom);
	const setConfirmDialog = useSetAtom(confirmDialogAtom);
	const fullItems = getQueueForSession(queueMap, runtimeId);
	const isCompacting = useAtomValue(isCompactingAtom);
	// 单飞锁：同一会话一次只允许一条撤回在途，避免连续点两条不同消息互相覆盖。
	const recallingRef = useRef(false);

	const items = useMemo<QueueCardItem[]>(() => {
		const compactionIndex = fullItems.findIndex((item) => item.kind === "context_compaction");
		return fullItems.map((item, index) => ({
			id: item.id,
			kind: item.kind,
			displayText: item.kind === "context_compaction" ? t("inputBar.drawer.contextCompaction") : item.displayText,
			canSendNow: item.kind === "message" && !isCompacting && (compactionIndex < 0 || index < compactionIndex),
		}));
	}, [fullItems, isCompacting, t]);

	const onReorder = useCallback(
		(orderedIds: readonly string[]) => {
			const byId = new Map(fullItems.map((item) => [item.id, item]));
			const next = orderedIds.map((id) => byId.get(id)).filter((item) => item !== undefined);
			setQueue({ runtimeId, items: next });
			void window.vetta.session.reorderQueuedMessages(runtimeId, [...orderedIds]).catch((err) => {
				console.warn("[useQueueCardModel] reorder failed", err);
			});
		},
		[fullItems, runtimeId, setQueue],
	);

	const onRemove = useCallback(
		(id: string) => {
			setQueue({ runtimeId, items: fullItems.filter((item) => item.id !== id) });
			void window.vetta.session.removeQueuedMessage(runtimeId, id).catch((err) => {
				console.warn("[useQueueCardModel] remove failed", err);
			});
		},
		[fullItems, runtimeId, setQueue],
	);

	const performRecall = useCallback(
		async (id: string) => {
			if (recallingRef.current) return;
			const originSession = store.get(activeSessionAtom);
			if (originSession && originSession.runtimeId !== runtimeId) return;
			const originDraftKey = originSession?.sessionPath ?? store.get(activeInputDraftKeyAtom) ?? "";
			const beforeSnapshot = composerDraftSnapshot(store);
			recallingRef.current = true;
			try {
				const recalled = await window.vetta.session.recallQueuedMessage(runtimeId, id);
				if (!recalled) return;
				const latestQueue = getQueueForSession(store.get(messageQueueBySessionAtom), runtimeId);
				setQueue({ runtimeId, items: latestQueue.filter((item) => item.id !== id) });
				const draft = buildRecalledComposerDraft(runtimeId, recalled, store);

				const currentSession = store.get(activeSessionAtom);
				if (currentSession && currentSession.runtimeId !== runtimeId) {
					// 用户已在 IPC 飞行期间切走会话：不污染新会话输入框，但把撤回内容保存到原会话草稿桶，切回后可继续编辑。
					saveRecalledDraftToSession(originDraftKey, draft, store);
					return;
				}
				if (composerDraftChangedSince(beforeSnapshot, store) && composerHasDraft(store)) {
					// IPC 飞行期间用户在输入框新敲了内容：不静默覆盖，弹确认框让用户决定。
					setConfirmDialog({
						title: t("messageList.edit.overwriteDraftTitle"),
						message: t("inputBar.drawer.queueEditOverwriteBody"),
						confirmLabel: t("messageList.edit.overwriteDraftConfirm"),
						cancelLabel: t("messageList.interrupt.cancel"),
						onConfirm: () => {
							const active = store.get(activeSessionAtom);
							if (active && active.runtimeId !== runtimeId) {
								saveRecalledDraftToSession(originDraftKey, draft, store);
								return;
							}
							applyRecalledDraftToComposer(draft, store);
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
		[runtimeId, setConfirmDialog, setQueue, store, t],
	);

	const onEdit = useCallback(
		(id: string) => {
			if (recallingRef.current) return;
			const start = (): void => {
				void performRecall(id);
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
		[performRecall, setConfirmDialog, store, t],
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
