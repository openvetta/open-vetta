import { activeSessionRuntimeIdAtom, modelImageInputNoticeBySessionAtom, retryProgressAtom } from "@shared/store/atoms";
import { MessageListFooter as MessageListFooterPrimitive } from "@vetta-org/theme-ui/chat";
import { useAtomValue, useSetAtom } from "jotai";
import { memo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { PluginTurnCardHost } from "../../plugins/components/PluginTurnCardHost";
import { classifyChatError } from "../services/classifyChatError";
import { StreamingIndicator } from "../components/message-list/AssistantMessage";
import { SwarmReplyCards } from "@domains/swarm/components/SwarmReplyCards";
import { SwarmTurnCard } from "@domains/swarm/components/SwarmTurnCard";

export const MessageListFooter = memo(function MessageListFooter({
	isCompacting,
	pendingLabel,
	waiting,
	sessionId,
	swarmRuntimeId,
}: {
	isCompacting: boolean;
	pendingLabel?: string;
	/** Runtime state; true while the live reply has not produced visible content. */
	waiting: boolean;
	/** Swarm replies only exist for an established live session. */
	sessionId?: string;
	/** Runtime of the shown session, which its swarm is stored under; not the session's path. */
	swarmRuntimeId?: string;
}) {
	const { t } = useTranslation("chat");
	const retryProgress = useAtomValue(retryProgressAtom);
	const noticeRuntimeId = useAtomValue(activeSessionRuntimeIdAtom);
	const imageNotices = useAtomValue(modelImageInputNoticeBySessionAtom);
	const setImageNotices = useSetAtom(modelImageInputNoticeBySessionAtom);
	const imageNotice = noticeRuntimeId ? imageNotices[noticeRuntimeId] : undefined;
	const dismissImageNotice = useCallback(() => {
		if (!noticeRuntimeId) return;
		setImageNotices((previous) => {
			const { [noticeRuntimeId]: _dismissed, ...rest } = previous;
			return rest;
		});
	}, [noticeRuntimeId, setImageNotices]);
	const retryKind = retryProgress ? classifyChatError(retryProgress.errorMessage, retryProgress.details) : undefined;
	const retryLabel = retryProgress
		? retryProgress.maxAttempts < 0
			? t("messageList.retryIndicatorUnlimited", { attempt: retryProgress.attempt })
			: t("messageList.retryIndicator", {
					attempt: retryProgress.attempt,
					maxAttempts: retryProgress.maxAttempts,
				})
		: null;
	const retryDetail = retryKind
		? t("messageList.retryReason", {
				reason: t(`messageList.errorBlock.kinds.${retryKind}.title`),
			})
		: null;
	return (
		<MessageListFooterPrimitive.Root>
			<MessageListFooterPrimitive.Presence>
				{pendingLabel ? (
					<MessageListFooterPrimitive.Pending key="pending" label={pendingLabel} />
				) : null}
				{isCompacting ? (
					<MessageListFooterPrimitive.Compacting
						key="compacting"
						label={t("messageList.compactionIndicator")}
					/>
				) : null}
				{!isCompacting && retryLabel ? (
					<MessageListFooterPrimitive.Retry
						key="retrying"
						label={retryLabel}
						detail={retryDetail}
					/>
				) : null}
				{imageNotice ? (
					<MessageListFooterPrimitive.Notice
						key="model-image-input-unsupported"
						label={t("messageList.modelImageInputUnsupported", { model: imageNotice.modelId })}
						dismissLabel={t("messageList.dismissNotice")}
						onDismiss={dismissImageNotice}
					/>
				) : null}
			</MessageListFooterPrimitive.Presence>
			{waiting && !pendingLabel && !isCompacting && !retryLabel ? (
				<MessageListFooterPrimitive.Waiting>
					<StreamingIndicator />
				</MessageListFooterPrimitive.Waiting>
			) : null}
			{sessionId ? <SwarmReplyCards /> : null}
			{swarmRuntimeId ? <SwarmTurnCard runtimeId={swarmRuntimeId} /> : null}
			<PluginTurnCardHost />
		</MessageListFooterPrimitive.Root>
	);
});
