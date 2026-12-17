import { perfSendBegin, perfSendMark } from "@shared/lib/perf-send";
import type { OpenSessionOptions, SendMessageOptions, SessionExecutionMode } from "@shared/store/atoms";
import { pendingSessionSendAtom, selectedModelAtom } from "@shared/store/atoms";
import { getDefaultStore } from "jotai";
import { useCallback, useRef } from "react";
import { dispatchConversationFeed } from "../../services/conversation-feed-store";
import type { StartNewSessionGoal } from "../../services/goal-mode-entry";
import { restoreStagedNewSessionSend, stageNewSessionSend } from "../../services/staged-new-session-send";
import type { SendInteractionContext } from "../input-bar/types";

interface NewSessionSendOptions {
	readonly cwd: string;
	readonly defaultConversationCwd?: string;
	readonly spaceId?: string;
	readonly draftKey?: string;
	readonly executionMode: SessionExecutionMode;
	/**
	 * 发送前必须先跑完的一步，返回真正的目标 cwd（新会话页用它把待创建的项目落盘）。
	 * 返回 null 表示放弃本次发送——重复发送闸门会随之释放，输入内容留在原地。
	 * 不传则直接用 {@link NewSessionSendOptions.cwd}。
	 */
	readonly prepareCwd?: () => Promise<string | null>;
	/**
	 * 目标 cwd 确定后、建会话前的一步：返回会话要运行的 worktree（ADR-0172）。
	 * undefined 表示照旧在项目目录运行，null 表示放弃本次发送。
	 */
	readonly prepareWorktree?: (cwd: string) => Promise<string | null | undefined>;
	readonly openSession: (
		cwd: string,
		sessionPath?: string,
		executionMode?: SessionExecutionMode,
		options?: OpenSessionOptions,
	) => Promise<void>;
	readonly sendMessage: (overrideText?: string, options?: SendMessageOptions) => Promise<unknown>;
	/**
	 * 选中单个智能体时带上它的身份。只传身份不传能力：主进程按身份查表裁剪
	 * 技能 / MCP / 插件白名单，渲染层不经手任何能力字段。
	 */
	readonly agentProfileId?: string;
}

export function useNewSessionSend(options: NewSessionSendOptions): {
	readonly send: (overrideText?: string, context?: SendInteractionContext) => Promise<void>;
	readonly startGoal: StartNewSessionGoal;
} {
	const sendingRef = useRef(false);
	const {
		cwd,
		defaultConversationCwd,
		spaceId,
		draftKey,
		executionMode,
		prepareCwd,
		prepareWorktree,
		openSession,
		sendMessage,
		agentProfileId,
	} = options;

	const send = useCallback(
		async (overrideText?: string, context?: SendInteractionContext): Promise<void> => {
			if (sendingRef.current) return;
			sendingRef.current = true;
			const interactionId = context?.interactionId ?? perfSendBegin("new-session-programmatic");
			perfSendMark("new-session-submit", interactionId);
			try {
				// 准备阶段也在闸门内：连点两下发送不会创建出两个项目。
				const targetCwd = prepareCwd ? await prepareCwd() : cwd;
				if (!targetCwd) return;
				const worktreePath = prepareWorktree ? await prepareWorktree(targetCwd) : undefined;
				if (worktreePath === null) return;
				const stagedInput = stageNewSessionSend(overrideText, interactionId);
				if (!stagedInput) return;
				const messageId = stagedInput.optimisticMessage.id;
				// pendingSessionSendAtom 是全局忙碌态（所有会话的输入栏与「正在回复」都读它），
				// 由这里设置也由这里负责收尾：无论打开被切走取代、建会话失败还是发送提前返回，
				// 都必须释放，否则别的会话会一直显示忙碌、暂停按钮也无从中止。
				const releasePending = (): void => {
					const store = getDefaultStore();
					if (store.get(pendingSessionSendAtom)?.messageId === messageId) store.set(pendingSessionSendAtom, null);
				};
				let settled = false;
				getDefaultStore().set(pendingSessionSendAtom, { messageId, interactionId });
				// 发送意图确认后立即建立 assistant 草稿，头像/名称与暂停按钮同帧出现；
				// 后续 session.create、订阅和 prompt 只负责让该草稿进入正式流式生命周期。
				dispatchConversationFeed({ type: "turn.pending", startedAt: Date.now() });
				try {
					await openSession(targetCwd, undefined, executionMode, {
						interactionId,
						...(agentProfileId ? { agentProfileId } : {}),
						...(worktreePath ? { worktreePath } : {}),
						newSessionDraftKey: draftKey,
						newConversationSpace: targetCwd === defaultConversationCwd ? spaceId : undefined,
						navigateBeforeCreate: true,
						preserveMessagesBeforeCreate: true,
						onCreateError: () => {
							settled = true;
							releasePending();
							restoreStagedNewSessionSend(stagedInput);
						},
						onPromptReady: async () => {
							settled = true;
							await sendMessage(undefined, {
								interactionId,
								stagedInput,
								stagedInputOrigin: "new-session",
							})
								.catch((error: unknown) => {
									console.error("[useNewSessionSend] prompt-ready send failed", error);
								})
								.finally(releasePending);
						},
					});
				} finally {
					// 打开被后来的切换取代（或水合失败）时 openSession 静默返回，首条消息从未派发：
					// 释放忙碌态，并把消息退回新会话草稿（已离开则留作可恢复项）。
					if (!settled) {
						releasePending();
						restoreStagedNewSessionSend(stagedInput);
					}
				}
			} finally {
				sendingRef.current = false;
			}
		},
		[
			agentProfileId,
			cwd,
			defaultConversationCwd,
			draftKey,
			spaceId,
			executionMode,
			prepareCwd,
			prepareWorktree,
			openSession,
			sendMessage,
		],
	);

	const startGoal = useCallback<StartNewSessionGoal>(
		async (objective) => {
			if (sendingRef.current) return null;
			sendingRef.current = true;
			const modelKey = getDefaultStore().get(selectedModelAtom);
			const interactionId = perfSendBegin("new-session-goal");
			perfSendMark("new-session-goal-submit", interactionId);
			try {
				const targetCwd = prepareCwd ? await prepareCwd() : cwd;
				if (!targetCwd) return null;
				const worktreePath = prepareWorktree ? await prepareWorktree(targetCwd) : undefined;
				if (worktreePath === null) return null;
				let startPromise: ReturnType<StartNewSessionGoal> | undefined;
				await openSession(targetCwd, undefined, executionMode, {
					interactionId,
					...(modelKey ? { initialGoalModelKey: modelKey } : {}),
					...(agentProfileId ? { agentProfileId } : {}),
					...(worktreePath ? { worktreePath } : {}),
					newSessionDraftKey: draftKey,
					newConversationSpace: targetCwd === defaultConversationCwd ? spaceId : undefined,
					navigateBeforeCreate: true,
					onPromptReady: (sessionId) => {
						startPromise = (async () => {
							if (modelKey) await window.vetta.session.updateSettings(sessionId, { modelKey });
							const state = await window.vetta.session.startGoal(sessionId, objective);
							return { sessionId, state };
						})();
						return startPromise;
					},
				});
				return startPromise ? await startPromise : null;
			} finally {
				sendingRef.current = false;
			}
		},
		[
			agentProfileId,
			cwd,
			defaultConversationCwd,
			draftKey,
			spaceId,
			executionMode,
			openSession,
			prepareCwd,
			prepareWorktree,
		],
	);

	return { send, startGoal };
}
