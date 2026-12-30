import { type ConversationUserMessageViewModel, userAuthoredText } from "@shared/conversation";
import { type InputSegment, parseInputSegments, segmentsToText } from "@shared/lib/input-tokens";
import {
	type ActiveSession,
	activeSessionAtom,
	appshotAttachmentAtom,
	browserCapturesAtom,
	confirmDialogAtom,
	inputValueAtom,
	isStreamingAtom,
	mentionedFilesAtom,
	messageNotesAtom,
	openSessionFnRef,
	pendingMessageEditAtom,
} from "@shared/store/atoms";
import { assignSpace, MAIN_SPACE, spaceOf, spacesAtom } from "@shared/store/spaces";
import { showToast } from "@shared/store/toast-atoms";
import { atom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { fullHistoryToChat, isUserImageFile } from "../services/chat-service";
import { dispatchConversationFeed } from "../services/conversation-feed-store";
import { canEditUserMessage, isEditingUserMessage, messageEditMode } from "../services/message-edit";
import { getSessionRuntimeWhenReady } from "../services/session-runtime-readiness";
import { cancelStagedPendingSessionSend, restoreStagedPendingSessionSend } from "../services/staged-new-session-send";

const DELETE_CONFIRMATION_SUPPRESSION_MS = 60_000;

type JotaiStore = ReturnType<typeof useStore>;

let deleteConfirmationSuppressedUntil = 0;

function matchesPromptRef(segment: InputSegment, ref: { readonly kind: string; readonly name: string }): boolean {
	return segment.kind === "skill" && segment.kind === ref.kind && segment.name === ref.name;
}

function fillInputFromUserMessage(message: ConversationUserMessageViewModel, store: JotaiStore): void {
	const { segments, legacyRef } = parseInputSegments(userAuthoredText(message.text));
	const ref = message.promptRef ?? legacyRef ?? null;
	const restored: InputSegment[] = [...segments];
	if (ref && ref.kind === "skill" && !restored.some((segment) => matchesPromptRef(segment, ref))) {
		restored.unshift({ kind: ref.kind, name: ref.name });
	}
	const covered = new Set(
		restored.flatMap((segment) => (segment.kind === "file" || segment.kind === "image" ? [segment.path] : [])),
	);
	for (const attachment of message.attachments ?? []) {
		if (
			covered.has(attachment.path) ||
			message.browserCaptures?.some((capture) => capture.imagePath === attachment.path)
		)
			continue;
		covered.add(attachment.path);
		restored.push(
			attachment.kind === "image" || isUserImageFile(attachment.path)
				? { kind: "image", path: attachment.path }
				: {
						kind: "file",
						path: attachment.path,
						isDirectory: attachment.kind === "directory",
					},
		);
	}
	store.set(inputValueAtom, segmentsToText(restored));
	store.set(appshotAttachmentAtom, null);
	store.set(browserCapturesAtom, message.browserCaptures?.map((capture) => ({ ...capture })) ?? []);
	store.set(messageNotesAtom, message.messageNotes ?? []);
}

function inputHasDraft(store: JotaiStore): boolean {
	return (
		store.get(inputValueAtom).trim().length > 0 ||
		store.get(mentionedFilesAtom).length > 0 ||
		store.get(appshotAttachmentAtom) !== null ||
		store.get(browserCapturesAtom).length > 0 ||
		store.get(messageNotesAtom).length > 0
	);
}

async function abortAndWait(runtimeId: string, store: JotaiStore): Promise<void> {
	const targetHasStopped = (): boolean =>
		store.get(activeSessionAtom)?.runtimeId === runtimeId && !store.get(isStreamingAtom);
	if (targetHasStopped()) return;
	await new Promise<void>((resolve) => {
		let settled = false;
		let abortSettled = false;
		let runningStopped = false;
		let unsubscribe: () => void = () => {};
		const finish = (): void => {
			if (settled) return;
			settled = true;
			unsubscribe();
			clearTimeout(timer);
			resolve();
		};
		// Wait for both the abort IPC and the running=false fact: onRunningChanged(false)
		// can arrive before AgentSession finishes transitioning from "cancelling" to "idle",
		// while a slow tool may outlive abort()'s bounded unwind wait.
		const maybeFinish = (): void => {
			if (abortSettled && (runningStopped || targetHasStopped())) finish();
		};
		const timer = setTimeout(finish, 8000);
		unsubscribe = window.vetta.session.onRunningChanged((payload) => {
			if (payload.sessionId === runtimeId && payload.running === false) {
				runningStopped = true;
				maybeFinish();
			}
		});
		if (targetHasStopped()) {
			finish();
			return;
		}
		void window.vetta.session
			.abort(runtimeId)
			.catch((error) => {
				console.error("[UserMessage] abort failed:", error);
			})
			.finally(() => {
				abortSettled = true;
				maybeFinish();
			});
	});
}

async function reloadChatHistory(runtimeId: string, store: JotaiStore): Promise<void> {
	const history = await window.vetta.session.getFullHistory(runtimeId);
	if (store.get(activeSessionAtom)?.runtimeId === runtimeId) {
		dispatchConversationFeed({ type: "feed.replaced", items: fullHistoryToChat(history) }, store);
	}
}

function useInterruptibleUserMessageAction({
	isStreaming,
	onAbortEdit,
}: {
	readonly isStreaming: boolean;
	readonly onAbortEdit?: () => void;
}) {
	const { t } = useTranslation("chat");
	const store = useStore();
	const setConfirmDialog = useSetAtom(confirmDialogAtom);
	return useCallback(
		(kind: "switch" | "fork", action: (session: ActiveSession) => void | Promise<void>) => {
			// Bind the intent before confirmation; confirmation may outlive the current page.
			const target = getSessionRuntimeWhenReady(store);
			const run = (): void => {
				void (async () => {
					const session = await target;
					if (!session) return;
					if (isStreaming) {
						if (store.get(activeSessionAtom)?.runtimeId === session.runtimeId) onAbortEdit?.();
						await abortAndWait(session.runtimeId, store);
					}
					await action(session);
				})().catch((error) => {
					console.error("[UserMessage] history action failed:", error);
					showToast({
						variant: "error",
						message: t(kind === "fork" ? "messageList.forkFailed" : "messageList.actionFailed"),
					});
				});
			};
			if (!isStreaming) {
				run();
				return;
			}
			setConfirmDialog({
				title: t(kind === "switch" ? "messageList.interrupt.switchTitle" : "messageList.interrupt.forkTitle"),
				message: t(kind === "switch" ? "messageList.interrupt.switchBody" : "messageList.interrupt.forkBody"),
				confirmLabel: t("messageList.interrupt.confirm"),
				cancelLabel: t("messageList.interrupt.cancel"),
				variant: "danger",
				onConfirm: run,
			});
		},
		[isStreaming, onAbortEdit, setConfirmDialog, t, store],
	);
}

export function useUserMessageEditAction({
	message,
	isLastUserMessage,
	enabled,
}: {
	readonly message: ConversationUserMessageViewModel;
	readonly isLastUserMessage: boolean;
	readonly enabled: boolean;
}) {
	const { t } = useTranslation("chat");
	const store = useStore();
	const setConfirmDialog = useSetAtom(confirmDialogAtom);
	// 每条用户消息都挂这个 hook：只订阅「是不是我在编辑」，进出编辑时不让整列消息重渲染。
	const entryId = message.entryId;
	const available = canEditUserMessage({ enabled, isLastUserMessage, entryId });
	const mode = messageEditMode(isLastUserMessage);
	const pendingAtom = useMemo(
		() => atom((get) => isEditingUserMessage(get(pendingMessageEditAtom), entryId, isLastUserMessage)),
		[entryId, isLastUserMessage],
	);
	const pending = useAtomValue(pendingAtom);
	const fill = useCallback(
		async (target: Promise<ActiveSession | null>) => {
			let entryId = message.entryId;
			if (!entryId) {
				const staged = cancelStagedPendingSessionSend(message.id);
				if (staged) {
					restoreStagedPendingSessionSend(staged, { overwriteComposer: true }, store);
					return;
				}
				const session = await target;
				if (!session) return;
				const history = await window.vetta.session.getFullHistory(session.runtimeId);
				if (store.get(activeSessionAtom)?.runtimeId !== session.runtimeId) return;
				for (let index = history.length - 1; index >= 0; index--) {
					const entry = history[index];
					if (entry.type === "message" && entry.message.role === "user" && entry.entryId) {
						entryId = entry.entryId;
						break;
					}
				}
			}
			if (!entryId) return;
			fillInputFromUserMessage(message, store);
			store.set(pendingMessageEditAtom, { entryId, mode });
		},
		[message, mode, store],
	);
	const onEdit = useCallback(() => {
		const target = getSessionRuntimeWhenReady(store);
		const draftKey = store.get(activeSessionAtom)?.sessionPath;
		const start = (): void => {
			if (store.get(activeSessionAtom)?.sessionPath !== draftKey) return;
			void fill(target).catch((error) => {
				console.error("[UserMessage] prepare edit failed:", error);
				showToast({ variant: "error", message: t("messageList.actionFailed") });
			});
		};
		if (inputHasDraft(store) && !pending) {
			setConfirmDialog({
				title: t("messageList.edit.overwriteDraftTitle"),
				message: t("messageList.edit.overwriteDraftBody"),
				confirmLabel: t("messageList.edit.overwriteDraftConfirm"),
				cancelLabel: t("messageList.interrupt.cancel"),
				onConfirm: start,
			});
			return;
		}
		start();
	}, [fill, pending, setConfirmDialog, t, store]);

	return { available, mode, onEdit, pending };
}

export function useUserMessageHistoryActions({
	message,
	isStreaming,
	onAbortEdit,
	forkEnabled,
}: {
	readonly message: ConversationUserMessageViewModel;
	readonly isStreaming: boolean;
	readonly onAbortEdit?: () => void;
	readonly forkEnabled: boolean;
}) {
	const { t } = useTranslation("chat");
	const store = useStore();
	const runInterruptible = useInterruptibleUserMessageAction({ isStreaming, onAbortEdit });
	const branch = message.branch;
	const canSwitch = Boolean(branch && branch.siblings.length > 1 && message.entryId);
	const onSwitch = useCallback(
		(direction: -1 | 1) => {
			if (!branch || !message.entryId) return;
			const targetId = branch.siblings[branch.index + direction];
			if (!targetId || targetId === message.entryId) return;
			store.set(pendingMessageEditAtom, null);
			runInterruptible("switch", async (session) => {
				await window.vetta.session.switchBranch(session.runtimeId, targetId);
				await reloadChatHistory(session.runtimeId, store);
			});
		},
		[branch, message.entryId, runInterruptible, store],
	);
	const onFork = useCallback(() => {
		const entryId = message.entryId;
		if (!entryId) return;
		runInterruptible("fork", async (session) => {
			if (store.get(activeSessionAtom)?.runtimeId === session.runtimeId) {
				store.set(pendingMessageEditAtom, null);
			}
			const { path } = await window.vetta.session.forkSession(session.runtimeId, entryId);
			const sourceSpaceId = spaceOf(store.get(spacesAtom), { kind: "conversation", key: session.sessionPath });
			if (sourceSpaceId !== MAIN_SPACE) {
				store.set(spacesAtom, (state) => assignSpace(state, { kind: "conversation", key: path }, sourceSpaceId));
			}
			if (store.get(activeSessionAtom)?.runtimeId !== session.runtimeId) return;
			try {
				await openSessionFnRef.current?.(session.cwd, path);
			} catch (error) {
				// The fork exists on disk; reporting it as a failed fork would be misleading.
				console.error("[UserMessage] open forked session failed:", error);
				showToast({ variant: "error", message: t("messageList.forkOpenFailed") });
			}
		});
	}, [message.entryId, runInterruptible, t, store]);

	return {
		branchIndex: branch?.index ?? 0,
		branchTotal: branch?.siblings.length ?? 0,
		canSwitch,
		forkAvailable: forkEnabled && Boolean(message.entryId),
		onFork,
		onNext: () => onSwitch(1),
		onPrevious: () => onSwitch(-1),
	};
}

export function useUserMessageDeleteAction({
	message,
	isStreaming,
	onAbortEdit,
	enabled,
}: {
	readonly message: ConversationUserMessageViewModel;
	readonly isStreaming: boolean;
	readonly onAbortEdit?: () => void;
	readonly enabled: boolean;
}) {
	const { t } = useTranslation("chat");
	const store = useStore();
	const setConfirmDialog = useSetAtom(confirmDialogAtom);
	const available = enabled && Boolean(message.entryId);
	const perform = useCallback(
		async (suppressForOneMinute: boolean, target: Promise<ActiveSession | null>) => {
			const entryId = message.entryId;
			if (!entryId) return;
			const session = await target;
			if (!session) return;
			if (isStreaming) {
				if (store.get(activeSessionAtom)?.runtimeId === session.runtimeId) onAbortEdit?.();
				await abortAndWait(session.runtimeId, store);
			}
			await window.vetta.session.deleteMessage(session.runtimeId, entryId);
			if (suppressForOneMinute) {
				deleteConfirmationSuppressedUntil = Date.now() + DELETE_CONFIRMATION_SUPPRESSION_MS;
			}
			if (
				store.get(pendingMessageEditAtom)?.entryId === entryId &&
				store.get(activeSessionAtom)?.runtimeId === session.runtimeId
			) {
				store.set(pendingMessageEditAtom, null);
			}
			await reloadChatHistory(session.runtimeId, store);
		},
		[isStreaming, message.entryId, onAbortEdit, store],
	);
	const onDelete = useCallback(() => {
		if (!available) return;
		const target = getSessionRuntimeWhenReady(store);
		const run = (suppress: boolean): void => {
			void perform(suppress, target).catch((error) => {
				console.error("[UserMessage] delete failed:", error);
				showToast({ variant: "error", message: t("messageList.actionFailed") });
			});
		};
		if (Date.now() < deleteConfirmationSuppressedUntil) {
			run(false);
			return;
		}
		setConfirmDialog({
			title: t("messageList.delete.title"),
			message: t(isStreaming ? "messageList.delete.streamingBody" : "messageList.delete.body"),
			confirmLabel: t("messageList.delete.confirm"),
			cancelLabel: t("messageList.interrupt.cancel"),
			checkbox: { label: t("messageList.delete.suppressForOneMinute"), checked: false },
			variant: "danger",
			onConfirm: run,
		});
	}, [available, isStreaming, perform, setConfirmDialog, store, t]);

	return { available, onDelete };
}

export { useUserMessageContextMenu, useUserMessageCopyAction } from "./userMessageMenu";
