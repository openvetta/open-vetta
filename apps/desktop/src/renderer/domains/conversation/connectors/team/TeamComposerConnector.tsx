import { LEGACY_UNRECORDED_EXECUTION_MODE } from "@/shared/execution-mode-defaults";
import { InputBarToolbar } from "../../components/input-bar/InputBarToolbarActions";
import { TeamModelSelector } from "./TeamModelSelector";
import { type InputSegment, isImagePath, parseInputSegments } from "@shared/lib/input-tokens";
import { prepareLocalAttachments } from "@shared/lib/remote-attachments";
import { pathBasename, toVettaFileUrl } from "@shared/lib/utils";
import { filePreviewAtom } from "@shared/store/file-preview-atoms";
import { pluginConversationOverrideAtom, promptAttachmentAtom } from "@shared/store/atoms";
import { useAtom, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { publishPluginTurnStart } from "@domains/plugins/runtime/plugin-host-bridge";
import { useBottomPanelPills } from "@domains/bottom-panel/hooks/useBottomPanelPills";
import type { WorkSurfaceScope } from "@shared/workspace/work-surface";
import { InputBar } from "../../components/InputBar";
import { ContextRing } from "../../components/ContextRing";
import type { AtPanelItem } from "../../components/AtPanel";
import type { InputBarContentWidth, InputBarModel } from "../../components/input-bar/types";
import { useInputBarContextMenuModel } from "../../components/input-bar/useInputBarContextMenuModel";
import { useInputBarTriggerModel } from "../../components/input-bar/useInputBarTriggerModel";
import { useSpeechInput } from "../../components/input-bar/useSpeechInput";
import { useInputBarInteractionSource } from "../../components/input-bar/useInputBarSources";
import {
	focusInputEditor,
	insertMemberToken,
	removeMemberToken,
	replaceInputSegments,
} from "../../components/input-bar/editor/inputEditorHandle";
import { type ComposerDraftSource, PluginComposerActions } from "../../components/input-bar/PluginComposerActions";
import type { ChatConversationItem } from "@shared/store/atoms";
import {
	useContextRingModel,
	useContextRingScopeModels,
	type ContextRingModel,
} from "../../hooks/useContextRingModel";
import { useExecutionModeSelectorModel } from "../../hooks/useExecutionModeSelectorModel";
import type { TeamAttachmentViewModel, TeamChatActions, TeamComposerViewModel } from "./teamChatModel";
import { agentAvatarUrl } from "@shared/agent-teams/agent-avatar";

const VETTA_PATH_MIME = "application/vetta-path";

function attachmentFromPath(path: string): TeamAttachmentViewModel {
	return {
		path,
		name: pathBasename(path),
		kind: isImagePath(path) ? "image" : "file",
	};
}

type DraftMemberMention = NonNullable<TeamComposerViewModel["draftMemberMentions"]>[number];

function projectMemberSegments(
	draft: string,
	draftMentions: readonly DraftMemberMention[],
	teamMembers: TeamComposerViewModel["members"],
): readonly InputSegment[] {
	const mentions = [...draftMentions].sort((left, right) => left.start - right.start);
	if (mentions.length === 0) return parseInputSegments(draft).segments;
	const members = new Map(teamMembers.map((member) => [member.id, member]));
	const segments: InputSegment[] = [];
	let cursor = 0;
	for (const mention of mentions) {
		const member = members.get(mention.participantId);
		if (
			!member ||
			mention.start < cursor ||
			mention.end > draft.length ||
			draft.slice(mention.start, mention.end) !== `@${mention.handle}`
		)
			continue;
		segments.push(...parseInputSegments(draft.slice(cursor, mention.start)).segments);
		segments.push({
			kind: "member",
			memberId: member.id,
			handle: mention.handle,
			label: member.name,
			avatar: agentAvatarUrl(member),
			meta: `@${mention.handle}`,
		});
		cursor = mention.end;
	}
	segments.push(...parseInputSegments(draft.slice(cursor)).segments);
	return segments;
}

function projectTeamDraftSegments(model: TeamComposerViewModel): readonly InputSegment[] {
	return projectMemberSegments(model.draft, model.draftMemberMentions ?? [], model.members);
}

/**
 * 插件整段改写草稿后，把文字里的 `@handle` 重新认成成员标记。改写只给回纯文字，不认回来的话
 * 点名的成员就丢了，消息改发给负责人。前面紧挨着字母数字的 `@`（邮箱）不算；
 * 一个 handle 是另一个的前缀时先认长的。
 */
function teamDraftSegmentsFromText(
	text: string,
	members: TeamComposerViewModel["members"],
): readonly InputSegment[] {
	const handles = members
		.map((member) => ({ id: member.id, handle: member.handle.trim() || member.id }))
		.sort((left, right) => right.handle.length - left.handle.length);
	const mentions: DraftMemberMention[] = [];
	for (let index = 0; index < text.length; index++) {
		if (text[index] !== "@" || /[\w@]/.test(text[index - 1] ?? "")) continue;
		const found = handles.find(
			({ handle }) => text.startsWith(`@${handle}`, index) && !/[\w-]/.test(text[index + 1 + handle.length] ?? ""),
		);
		if (!found) continue;
		const end = index + 1 + found.handle.length;
		mentions.push({ participantId: found.id, handle: found.handle, start: index, end });
		index = end - 1;
	}
	return projectMemberSegments(text, mentions, members);
}

export function TeamComposerConnector({
	model,
	actions,
	workSurface,
	onExpandedChange,
	contentWidth = "compact",
	readFeedItems,
}: {
	readonly model: TeamComposerViewModel;
	readonly actions: TeamChatActions;
	readonly workSurface: WorkSurfaceScope | null;
	readonly contentWidth?: InputBarContentWidth;
	/** 命令区展开回调：新会话页据此淡出 hero，否则 hero（含装饰件）会压住向上生长的面板。 */
	readonly onExpandedChange?: (expanded: boolean) => void;
	/** 团队会话此刻的对话流，供插件读最近消息；新会话页没有对话，不传。须是稳定引用。 */
	readonly readFeedItems?: () => readonly ChatConversationItem[];
}): JSX.Element {
	const { t } = useTranslation("chat");
	const setFilePreview = useSetAtom(filePreviewAtom);
	// 插件挂在输入框上的引用：团队会话与单智能体共用同一个 atom，展示与摘除都得接上，
	// 否则用户在落地区点了一下，输入框这边毫无反应。
	const [promptAttachment, setPromptAttachment] = useAtom(promptAttachmentAtom);
	const setPluginConversation = useSetAtom(pluginConversationOverrideAtom);
	const teamCwd = model.workspace?.cwd ?? null;
	const teamSessionId = model.activeSessionId ?? null;
	// 团队会话从来不会写进 activeSessionAtom，插件那边因此既不知道工作目录、也收不到轮次
	// 事件。这里把团队工作区显式报给事件桥，落地区挂上来的东西发送后才有地方可落。
	const publishedRef = useRef<string | null>(null);
	useEffect(() => {
		const token = `${teamSessionId ?? ""}:${teamCwd ?? ""}`;
		publishedRef.current = token;
		setPluginConversation({ id: teamSessionId, cwd: teamCwd, ...(readFeedItems ? { readItems: readFeedItems } : {}) });
		return () => {
			// 新会话页与团队会话页可能短暂同时挂载：只有还是自己那一份时才收回，
			// 否则会把后挂载的那个工作区一起清掉。
			if (publishedRef.current === token) setPluginConversation(null);
		};
	}, [readFeedItems, setPluginConversation, teamCwd, teamSessionId]);
	const [dragKind, setDragKind] = useState<"files" | "internal" | null>(null);
	const isStreaming = model.status === "sending" || model.status === "streaming" || model.status === "cancelling";
	const isEmpty = model.draft.trim().length === 0 && model.attachments.length === 0;
	const editorSegments = useMemo(() => projectTeamDraftSegments(model), [model]);
	// 输入框插件按钮读写的是团队自己的草稿；点击时才读，用 ref 取最新值，不让按钮随打字重渲。
	const latestDraft = useRef({ draft: model.draft, members: model.members });
	latestDraft.current = { draft: model.draft, members: model.members };
	const hasDraft = model.draft.trim().length > 0;
	const composerDraft = useMemo<ComposerDraftSource>(
		() => ({
			hasDraft,
			read: () => latestDraft.current.draft,
			replace: (text) => {
				replaceInputSegments(teamDraftSegmentsFromText(text, latestDraft.current.members));
				focusInputEditor();
			},
		}),
		[hasDraft],
	);
	const atItems = useMemo<readonly AtPanelItem[]>(
		() => model.members.map((member) => {
			const handle = member.handle.trim() || member.id;
			const isLeader = member.id === model.leaderMemberId;
			const roleLabel = isLeader
				? model.labels.leaderRoute
				: member.name.trim() || model.labels.memberRoleFallback;
			return {
				kind: "team-member",
				id: member.id,
				name: member.name.trim() || `@${handle}`,
				insertText: `@${handle} `,
				avatar: agentAvatarUrl(member),
				meta: `${roleLabel} · @${handle}`,
				keywords: [handle, roleLabel],
			};
		}),
		[model.leaderMemberId, model.labels, model.members],
	);
	const handleAtItemSelect = useCallback((item: AtPanelItem) => {
		const handle = item.insertText.trim().replace(/^@+/, "");
		insertMemberToken(item.id, handle, item.name.replace(/^@+/, "") || handle, item.avatar, item.meta, {
			replaceTrigger: true,
		});
	}, []);
	const trigger = useInputBarTriggerModel({
		activeSession:
		model.workspace?.cwd && model.activeSessionId
				? { cwd: model.workspace.cwd, runtimeId: model.activeSessionId }
				: null,
		canSend: model.canSend,
		firstSuggestion: undefined,
		focusInputRequest: 0,
		hasSession: model.editorEnabled,
		isEmpty,
		isStreaming,
		activityWorkspaceId: model.workspace?.id,
		onAbort: actions.abort,
		...(onExpandedChange ? { onExpandedChange } : {}),
		onSend: (_overrideText, context) => {
			// 团队会话没有插件可订阅的单一 runtime，轮次开始由这里直报。
			publishPluginTurnStart();
			// 发出去就摘掉，与单智能体一致：附件描述的是「这一条带着什么」，留在下沿会
			// 让用户以为下一条还带着它。`sticky` 由插件自己决定何时清。
			if (promptAttachment && promptAttachment.lifecycle !== "sticky") setPromptAttachment(null);
			console.info("[agent-team] input trigger send", {
				activeSessionId: model.activeSessionId,
				canSend: model.canSend,
				status: model.status,
				draftLength: model.draft.trim().length,
				attachmentCount: model.attachments.length,
			});
			return actions.send(context?.streamingBehavior);
		},
		onAtItemSelect: handleAtItemSelect,
	});
	const speechInput = useSpeechInput(model.editorEnabled);
	const interactions = useInputBarInteractionSource(model.runtimeSessionIds ?? []);
	const executionModeModel = useExecutionModeSelectorModel({
		// 历史团队会话文档缺 executionMode 字段时保持旧语义。
		mode: model.executionMode ?? LEGACY_UNRECORDED_EXECUTION_MODE,
		isStreaming,
		onSelectMode: actions.setExecutionMode ?? (() => undefined),
	});
	const contextUsageModel = useContextRingModel({
		usage: model.contextUsage ?? null,
		isCompacting: model.isCompacting ?? false,
	}, true);
	const contextScopes = useContextRingScopeModels(
		model.members.map((member) => {
			const runtimeSessionId = model.memberRuntimeIds?.[member.id];
			return {
				id: member.id,
				label: member.name,
				avatar: member.avatar,
				blueprintId: member.blueprintId,
				usage: runtimeSessionId ? model.contextUsagesByRuntime?.[runtimeSessionId] ?? null : null,
				isCompacting: runtimeSessionId ? model.compactingByRuntime?.[runtimeSessionId] === true : false,
			};
		}),
		true,
	);
	const contextRingModel = contextUsageModel
		? contextUsageModel
		: (contextScopes[0]?.model ?? null);
	const renderContextRing = useCallback(
		(model: ContextRingModel) => (
			<ContextRing.Root model={model}>
				<ContextRing.Trigger className="mr-1 shrink-0" />
				<ContextRing.Content>
					{contextScopes.length > 1 ? (
						<ContextRing.ScopeList>
							{contextScopes.map((scope) => (
								<ContextRing.Scope key={scope.id} {...scope} />
							))}
						</ContextRing.ScopeList>
					) : null}
					<ContextRing.Details />
				</ContextRing.Content>
			</ContextRing.Root>
		),
		[contextScopes],
	);
	const contextMenu = useInputBarContextMenuModel({
		activeRuntimeId: model.activeSessionId ?? undefined,
		hasSession: model.editorEnabled,
	});
	const imageAttachments = useMemo(
		() =>
			model.attachments
				.filter((attachment) => attachment.kind === "image")
				.map((attachment, index) => ({
					path: attachment.path,
					name: attachment.name,
					url: toVettaFileUrl(attachment.path),
					label: t("inputBar.capsule.imageBadge", { index: index + 1 }),
				})),
		[model.attachments, t],
	);
	const bottomPanelPills = useBottomPanelPills(workSurface);

	const detectDragKind = useCallback((event: DragEvent): "files" | "internal" | null => {
		const types = Array.from(event.dataTransfer.types);
		if (types.includes(VETTA_PATH_MIME)) return "internal";
		if (types.includes("Files")) return "files";
		return null;
	}, []);
	const onDragEnter = useCallback((event: DragEvent<Element>) => {
		const kind = detectDragKind(event);
		if (!kind || !model.editorEnabled) return;
		event.preventDefault();
		event.stopPropagation();
		setDragKind(kind);
	}, [detectDragKind, model.editorEnabled]);
	const onDragOver = useCallback((event: DragEvent<Element>) => {
		if (!detectDragKind(event) || !model.editorEnabled) return;
		event.preventDefault();
		event.stopPropagation();
		event.dataTransfer.dropEffect = "copy";
	}, [detectDragKind, model.editorEnabled]);
	const onDragLeave = useCallback((event: DragEvent<Element>) => {
		event.preventDefault();
		event.stopPropagation();
		const related = event.relatedTarget;
		if (related instanceof Node && event.currentTarget.contains(related)) return;
		setDragKind(null);
	}, []);
	const onDrop = useCallback((event: DragEvent<Element>) => {
		const kind = detectDragKind(event);
		setDragKind(null);
		if (!kind || !model.editorEnabled) return;
		event.preventDefault();
		event.stopPropagation();
		if (kind === "internal") {
			const path = event.dataTransfer.getData(VETTA_PATH_MIME);
			if (path) actions.addAttachments([attachmentFromPath(path)]);
			return;
		}
		const additions = Array.from(event.dataTransfer.files)
			.map((file) => window.vetta.fs.pathForFile(file))
			.filter((path): path is string => Boolean(path))
			.map(attachmentFromPath);
		if (additions.length === 0) return;
		void prepareLocalAttachments(additions, { cwd: model.projectCwd, sessionId: model.activeSessionId }).then(
			actions.addAttachments,
		);
	}, [actions, detectDragKind, model.activeSessionId, model.editorEnabled, model.projectCwd]);

	const routing = useMemo<InputBarModel["routing"]>(() => {
		const defaultRole = model.labels.memberRoleFallback;
		return {
			labels: {
				trigger: t("inputBar.mention.trigger"),
				title: t("inputBar.mention.title"),
				hint: t("inputBar.mention.hint"),
				empty: t("inputBar.mention.empty"),
				clear: t("inputBar.mention.clear"),
				selected: (count: number) => t("inputBar.mention.selected", { count }),
			},
			participants: model.members.map((member) => {
				const isLeader = member.id === model.leaderMemberId;
				const roleLabel = isLeader
					? model.labels.leaderRoute
					: member.name.trim() || defaultRole;
				return {
					id: member.id,
					name: member.name,
					avatar: agentAvatarUrl(member),
					blueprintId: member.blueprintId,
					badgeLabel: roleLabel,
					selected: member.selected,
					status: member.status,
					onSelect: () => {
						if (member.selected) {
							removeMemberToken(member.id);
							return;
						}
						const handle = member.handle.trim() || member.id;
						insertMemberToken(member.id, handle, member.name, agentAvatarUrl(member), `@${handle}`);
					},
				};
			}),
		};
	}, [actions, model.labels, model.leaderMemberId, model.members, t]);

	const inputModel: InputBarModel = {
		contentWidth,
		dropZone: {
			dragKind,
			enabled: model.editorEnabled,
			labels: {
				releaseToRef: t("dropZone.releaseToRef"),
				internalRef: t("dropZone.internalRef"),
				externalRef: t("dropZone.externalRef"),
			},
			onDragEnter,
			onDragOver,
			onDragLeave,
			onDrop,
		},
		isStreaming,
		pendingQuestion: interactions.pendingQuestion,
		pendingMcpElicitation: interactions.pendingMcpElicitation,
		imageAttachments,
		activeActions: [],
		appshotAttachment: null,
		hasSession: model.editorEnabled,
		canSend: model.canSend,
		isEmpty,
		showPlaceholder: model.draft.length === 0,
		hasCapsules: model.attachments.length > 0,
		effectiveCwd: model.workspace?.cwd ?? "",
		placeholderTexts: [model.labels.placeholder],
		placeholderRotating: false,
		isFocused: trigger.isFocused,
		drawerItems: interactions.sandboxPermission
			? [{
				kind: "sandbox-permission",
				id: interactions.sandboxPermission.requestId,
				label: t("inputBar.drawer.permissionLabel"),
				desc: t("inputBar.drawer.permissionDesc"),
				pulsing: true,
				request: interactions.sandboxPermission,
			}]
			: [],
		drawerActiveTab: null,
		todo: null,
		goal: null,
		bottomPanelPills,
		speechInput,
		hasPromptAttachment: Boolean(promptAttachment),
		promptAttachmentIcon: promptAttachment?.icon,
		promptAttachmentIconUrl: promptAttachment?.ownerPluginIconUrl,
		promptAttachmentLabel: promptAttachment?.label,
		promptAttachmentLabels:
			promptAttachment?.labels ?? (promptAttachment ? [promptAttachment.label] : undefined),
		pendingMessageEdit: false,
		pendingEditHint: t("messageList.edit.pendingHint"),
		cancelPendingEditLabel: t("messageList.interrupt.cancel"),
		contextMenu: contextMenu.contextMenu,
			editor: {
			namespace: `team-chat:${model.activeSessionId ?? "new"}`,
			value: model.draft,
			segments: editorSegments,
			history: model.history,
			onValueChange: actions.setDraft,
			persistenceId: model.activeSessionId,
			cwd: model.projectCwd,
		},
		commands: {
			slashOpen: trigger.slashOpen,
			slashVisible: trigger.slashVisible,
			slashFilter: trigger.slashFilter,
			atOpen: trigger.atOpen,
			atFilter: trigger.atFilter,
			atItems,
			onTriggerChange: trigger.handleTriggerChange,
			onSlashClose: trigger.handleSlashClose,
			onSlashSelect: trigger.handleSlashSelect,
			onConnectorSelect: trigger.handleConnectorSelect,
			onAtClose: trigger.handleAtClose,
			onAtSelect: trigger.handleAtSelect,
			onOpen: trigger.handlePlusClick,
		},
		routing,
		leadingTools: [{ kind: "execution-mode", model: executionModeModel }],
		executionModeInModelMenu: true,
		trailingTools: contextRingModel ? [{ kind: "context-usage", model: contextRingModel, render: renderContextRing }] : [],
		sendBehavior: "direct",
		labels: {
			capsule: {
				removeDefault: t("inputBar.capsule.removeDefault"),
				removeImage: t("inputBar.capsule.removeImage"),
				removeTooltip: (path) => t("inputBar.capsule.removeTooltip", { path }),
				activeGroup: (count) => t("inputBar.capsule.activeGroup", { count }),
			},
			permission: {
				deny: t("inputBar.permission.deny"),
				allow: t("inputBar.permission.allow"),
				allowSession: t("inputBar.permission.allowSession"),
			},
			toolbar: {
				skills: t("inputBar.toolbar.skills"),
				addImage: model.labels.attachImage,
				attachFile: model.labels.attachFile,
				queue: t("inputBar.drawer.queueLabel"),
			},
		},
		actions: {
			setFocused: trigger.setIsFocused,
			setDrawerActiveTab: trigger.setDrawerActiveTab,
			handleEnter: trigger.handleEnter,
			handleContextMenu: contextMenu.onContextMenu,
			removeImage: actions.removeAttachment,
			openImagePreview: (index) => setFilePreview({ items: imageAttachments, index }),
			removePromptAttachment: () => setPromptAttachment(null),
			removeAppshot: () => undefined,
			handleSelectImages: actions.selectImages,
			handleSelectFiles: actions.selectFiles,
			handleSend: trigger.handleSend,
			handleAbort: trigger.handleAbort,
			cancelPendingEdit: () => undefined,
		},
	};

	return (
		<InputBar model={inputModel}>
			<InputBarToolbar model={inputModel}>
				{model.editorEnabled ? (
					<PluginComposerActions
						surface={model.activeSessionId ? "conversation" : "new-session"}
						cwd={teamCwd}
						draft={composerDraft}
					/>
				) : null}
				<TeamModelSelector key={`${model.teamId}:${model.activeSessionId ?? "new"}`} model={model} actions={actions} />
			</InputBarToolbar>
		</InputBar>
	);
}
