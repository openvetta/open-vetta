import { useProjectActions } from "@domains/project/hooks/useProjects";
import { i18n } from "@shared/i18n";
import { resolveConversationScenario } from "@shared/lib/conversation-scenario";
import {
	abortMessageFnRef,
	activeSessionAtom,
	activeSessionStreamingAtom,
	activeToolNamesAtom,
	applyInputActionWorkingState,
	attachedImagesAtom,
	confirmDialogAtom,
	contextCompactionEligibilityAtom,
	contextUsageAtom,
	currentScenarioAtom,
	defaultConversationCwdAtom,
	emptySessionInputActionState,
	isCompactingAtom,
	lastActiveSessionAtom,
	newSessionInputDraftKey,
	openSessionFnRef,
	pageHeaderTitleAtom,
	pageHeaderTitleBadgeAtom,
	pageHeaderTitleHiddenAtom,
	pendingSessionCreationAtom,
	pendingSessionOpenAtom,
	promptAttachmentAtom,
	readSessionManagerFn,
	retryProgressAtom,
	sendMessageFnRef,
	sessionExecutionModeAtom,
	switchSessionInputDraftScope,
} from "@shared/store/atoms";
import { projectsAtom } from "@shared/store/project-atoms";
import { assignSpace, selectedSpaceAtom, spacesAtom } from "@shared/store/spaces";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { isSshProjectUri } from "@vetta/ssh-transport/project-uri";
import type { ConversationScenario } from "@vetta-org/plugin-sdk";
import type { NewSessionHeroIdentity } from "@vetta-org/theme-ui";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TeamChatActions, TeamChatViewModel } from "../../connectors/team/teamChatModel";
import { useSkillList } from "../../hooks/useSkillList";
import { releaseActiveSessionStream } from "../../services/chat-service";
import type { SendInteractionContext } from "../input-bar/types";
import { PANEL_SHIFT_MIN_ITEMS } from "./constants";
import { prepareProjectCwd } from "./project-selector/prepare-project-cwd";
import type { ProjectOption, ProjectSelection } from "./project-selector/project-selection";
import { useNewSessionProjectSelection } from "./project-selector/useNewSessionProjectSelection";
import {
	isTeamTarget,
	type NewSessionTargetKey,
	parseAgentTargetKey,
	parseNewSessionTarget,
	parseTeamTargetKey,
} from "./target";
import { createNewSessionTargetStrategyRegistry } from "./target-strategy";
import { useNewSessionActivityPanel } from "./useNewSessionActivityPanel";
import { type NewSessionContextBlockModel, useNewSessionContextBlock } from "./useNewSessionContextBlock";
import { useNewSessionHeroEntry } from "./useNewSessionHeroEntry";
import { useNewSessionModelDefault } from "./useNewSessionModelDefault";
import { useNewSessionSend } from "./useNewSessionSend";
import { useNewSessionTargetIdentity } from "./useNewSessionTargetIdentity";
import { useNewSessionTeamDraft } from "./useNewSessionTeamDraft";
import { useShortViewport } from "./useShortViewport";
import { type NewSessionWorktreeModel, useNewSessionWorktree } from "./worktree/useNewSessionWorktree";

interface NewSessionPageModel {
	/** 右侧活动面板是否展开（与会话页、项目详情页共用同一状态）。 */
	activityOpen: boolean;
	avatarAutoplay: boolean;
	/** 命令区（`/` 或「+」展开）是否打开：hero 随之淡出让位。 */
	commandPanelExpanded: boolean;
	/**
	 * 输入栏是否要为命令区下沉。
	 * 条目少时面板长不到会盖住 hero 的高度，那趟位移纯属多余，因此不跟 expanded 一致。
	 */
	commandPanelShift: boolean;
	cwd: string;
	/** 活动面板根目录；「对话」与待创建项目下为 null，文件面板走空态而不是暴露 conversation 根。 */
	activityPanelCwd: string | null;
	greetingTitle: string;
	/**
	 * 活动面板要用的对话场景：按「这一页将要建出什么样的会话」推导，而不是看全局
	 * currentScenarioAtom（它恒为 conversation，会把项目会话专属的插件 tab 全部过滤掉）。
	 */
	activityPanelScenario: ConversationScenario;
	/** 选中的智能体/团队身份；null 时 hero 展示问候语。 */
	heroIdentity: NewSessionHeroIdentity | null;
	isShort: boolean;
	mounted: boolean;
	onAbort: () => Promise<void>;
	onCommandPanelExpandedChange: (expanded: boolean) => void;
	onSend: (overrideText?: string, context?: SendInteractionContext) => Promise<void>;
	onStartGoal: ReturnType<typeof useNewSessionSend>["startGoal"];
	onSelectPendingProject: (name: string) => void;
	onSelectProject: (cwd: string | null) => void;
	onSelectTarget: (targetKey: NewSessionTargetKey | null) => void;
	onToggleActivity: () => void;
	onTogglePin: () => Promise<void>;
	/** 待创建项目正在落盘：发送按钮与项目选择器都进入准备态。 */
	preparingProject: boolean;
	projectOptions: readonly ProjectOption[];
	projectSelection: ProjectSelection;
	projectTakenNames: readonly string[];
	/** 选中的会话对象：团队（`team:`）、单个智能体（`agent:`）或未选（普通对话）。 */
	targetKey: NewSessionTargetKey | null;
	/** 插件上下文区：由选中的目标或输入框里提到的能力唤起。 */
	contextBlock: NewSessionContextBlockModel;
	/** 分支 chip：本机 Git 项目里选会话在项目目录还是 worktree 里运行（ADR-0172）。 */
	worktree: NewSessionWorktreeModel;
	teamComposer: { readonly model: TeamChatViewModel | null; readonly actions: TeamChatActions | null };
	panelTitle: string;
	pinTitle: string;
	pinned: boolean;
	subtitle: string;
}

export function useNewSessionPageModel(): NewSessionPageModel {
	const { t } = useTranslation(["common", "chat"]);
	const search = useSearch({ strict: false }) as { cwd?: string; target?: string };
	const navigate = useNavigate();
	const defaultConversationCwd = useAtomValue(defaultConversationCwdAtom);
	const decodedCwd = search.cwd ? decodeURIComponent(search.cwd) : defaultConversationCwd;
	const store = useStore();
	const spaceId = useAtomValue(selectedSpaceAtom);
	const draftKey = newSessionInputDraftKey(decodedCwd, spaceId);
	const initialTargetKey = search.target ? parseNewSessionTarget(search.target) : null;
	const [targetKey, setTargetKey] = useState<NewSessionTargetKey | null>(
		initialTargetKey === "conversation" ? null : initialTargetKey,
	);
	useEffect(() => {
		setTargetKey(initialTargetKey === "conversation" ? null : initialTargetKey);
	}, [initialTargetKey]);
	// 单个智能体走的是普通会话链路，只在创建时多带一个身份；只有团队才需要 Team 编排。
	const selectedTeamKey = isTeamTarget(targetKey) ? targetKey : null;
	const selectedAgentProfileId = parseAgentTargetKey(targetKey);
	// 项目选择器只覆盖页面本地上下文，不切路由：草稿按 `new:${routeCwd}` 隔离，
	// 换项目若走路由就会把用户已经打好的正文换走。
	const projectSelection = useNewSessionProjectSelection(decodedCwd);
	const contextCwd = projectSelection.contextCwd;
	const contextName =
		projectSelection.selection?.name ?? contextCwd.split(/[\\/]/).filter(Boolean).pop() ?? contextCwd;
	const contextLabel =
		projectSelection.selection === null
			? t(selectedTeamKey ? "chat:newSession.teamNewWorkspaceContext" : "chat:newSession.defaultContext")
			: t("chat:newSession.projectContext", { name: contextName });

	// Hero 首帧即挂载（仅用 opacity 入场），避免 idle 延迟插入导致输入栏被顶动。
	const { mounted, avatarAutoplay } = useNewSessionHeroEntry(decodedCwd);
	const [commandPanelExpanded, setCommandPanelExpanded] = useState(false);
	const { open: activityOpen, toggle: handleToggleActivity } = useNewSessionActivityPanel(
		projectSelection.activityPanelCwd,
	);
	// 活动面板的对话场景：未选项目时按默认「对话」处理；选中项目后按该项目推导，
	// 让新会话页上的插件 tab 与发送后建出的会话一致（Team 与 Runtime 对齐为 project）。
	const projects = useAtomValue(projectsAtom);
	const activityPanelScenario = useMemo<ConversationScenario>(() => {
		const panelCwd = projectSelection.activityPanelCwd;
		if (selectedTeamKey) return "project";
		if (panelCwd === null) return "conversation";
		return resolveConversationScenario({
			cwd: panelCwd,
			defaultConversationCwd,
			projectType: projects.find((project) => project.cwd === panelCwd)?.type,
		});
	}, [defaultConversationCwd, projectSelection.activityPanelCwd, projects, selectedTeamKey]);
	const [pinned, setPinned] = useState(false);
	const setAttachedImages = useSetAtom(attachedImagesAtom);
	const setHeaderTitle = useSetAtom(pageHeaderTitleAtom);
	const setHeaderTitleBadge = useSetAtom(pageHeaderTitleBadgeAtom);
	const setHeaderTitleHidden = useSetAtom(pageHeaderTitleHiddenAtom);
	const setContextUsage = useSetAtom(contextUsageAtom);
	const setCompactionEligibility = useSetAtom(contextCompactionEligibilityAtom);
	const setIsCompacting = useSetAtom(isCompactingAtom);
	const setRetryProgress = useSetAtom(retryProgressAtom);
	const setActiveSession = useSetAtom(activeSessionAtom);
	const setActiveSessionStreaming = useSetAtom(activeSessionStreamingAtom);
	const setPendingSessionOpen = useSetAtom(pendingSessionOpenAtom);
	const setPendingSessionCreation = useSetAtom(pendingSessionCreationAtom);
	const setPromptAttachment = useSetAtom(promptAttachmentAtom);
	const setLastActiveSession = useSetAtom(lastActiveSessionAtom);
	const setCurrentScenario = useSetAtom(currentScenarioAtom);
	const setActiveToolNames = useSetAtom(activeToolNamesAtom);
	const executionMode = useAtomValue(sessionExecutionModeAtom);
	const openSession = useCallback<NonNullable<(typeof openSessionFnRef)["current"]>>(async (...args) => {
		await readSessionManagerFn(openSessionFnRef, "openSession")?.(...args);
	}, []);
	const sendMessage = useCallback<NonNullable<(typeof sendMessageFnRef)["current"]>>(async (...args) => {
		return await readSessionManagerFn(sendMessageFnRef, "sendMessage")?.(...args);
	}, []);
	const abortMessage = useCallback(async () => {
		await readSessionManagerFn(abortMessageFnRef, "abortMessage")?.();
	}, []);
	const { createProject } = useProjectActions();
	const setConfirm = useSetAtom(confirmDialogAtom);
	const [preparingProject, setPreparingProject] = useState(false);
	const { selection: currentSelection, applyCreatedProject } = projectSelection;

	// 待创建项目落盘 → 发送，失败则保留输入与选择、只弹错误，不导航。
	const prepareCwd = useCallback(
		(): Promise<string | null> =>
			prepareProjectCwd({
				selection: currentSelection,
				contextCwd,
				createProject,
				onCreated: applyCreatedProject,
				onPreparingChange: setPreparingProject,
				onError: (error) =>
					setConfirm({
						title: i18n.t("chat:newSession.projectSelector.createFailedTitle"),
						message: error instanceof Error ? error.message : String(error),
						confirmLabel: i18n.t("common:actions.close"),
						variant: "danger",
						onConfirm: () => {},
					}),
			}),
		[applyCreatedProject, contextCwd, createProject, currentSelection, setConfirm],
	);

	// 团队、远程项目与普通对话不提供 worktree：团队成员各有运行目录，远端要另行设计。
	const worktree = useNewSessionWorktree(
		currentSelection?.kind === "project" && !selectedTeamKey && !isSshProjectUri(currentSelection.cwd)
			? currentSelection.cwd
			: null,
	);

	const newSessionSend = useNewSessionSend({
		cwd: contextCwd,
		defaultConversationCwd,
		spaceId,
		draftKey,
		executionMode,
		prepareCwd,
		prepareWorktree: worktree.prepare,
		openSession,
		sendMessage,
		...(selectedAgentProfileId ? { agentProfileId: selectedAgentProfileId } : {}),
	});
	const teamDraft = useNewSessionTeamDraft({
		targetKey: selectedTeamKey,
		projectSelection: currentSelection,
		prepareCwd,
		onSent: (sessionId) => {
			if (!currentSelection)
				store.set(spacesAtom, (state) => assignSpace(state, { kind: "conversation", key: sessionId }, spaceId));
			const teamId = parseTeamTargetKey(selectedTeamKey);
			if (!teamId) return;
			void navigate({
				to: "/agent-teams/$teamId/sessions/$sessionId",
				params: { teamId, sessionId },
				replace: true,
			});
		},
	});
	const targetStrategies = useMemo(
		() =>
			createNewSessionTargetStrategyRegistry({
				conversationDispatch: newSessionSend.send,
				teamDispatch: teamDraft.send,
				teamKey: selectedTeamKey,
				// 单 Agent 与普通对话共用同一条 dispatch：两者都是普通会话，
				// 差别仅在于 useNewSessionSend 是否带上 agentProfileId。
				agentDispatch: newSessionSend.send,
				agentKey: selectedAgentProfileId ? targetKey : null,
			}),
		[newSessionSend.send, selectedAgentProfileId, selectedTeamKey, targetKey, teamDraft.send],
	);
	const handleSelectTarget = useCallback(
		(next: NewSessionTargetKey | null) => {
			setTargetKey(next);
			// Keep the selected target in the URL so a reload and the Team sidebar entry preserve intent.
			void navigate({
				to: "/new-session",
				search: { ...(search.cwd ? { cwd: search.cwd } : {}), ...(next ? { target: next } : {}) },
				replace: true,
			});
		},
		[navigate, search.cwd],
	);
	const heroIdentity = useNewSessionTargetIdentity(targetKey);
	const contextBlock = useNewSessionContextBlock({ targetKey, cwd: contextCwd });
	const isShort = useShortViewport();
	// 不带过滤词：要的是面板刚展开时那份完整列表的条目数，不能随用户打字过滤而抖。
	// 数据与命令区共用模块级缓存（InputBar 里的 CommandPanel 挂载即预取），命中即立即可用。
	const { items: skillItems } = useSkillList({
		open: commandPanelExpanded,
		cwd: contextCwd,
		filter: "",
		surface: "commandPalette",
		prefetch: true,
	});

	useNewSessionModelDefault(!selectedTeamKey);
	// 进入页面：草稿按 `new:${cwd}` 隔离恢复；其它上下文仍重置，避免串会话。
	// 用 layout effect 在首帧绘制前清掉旧会话状态，欢迎页不会先闪一下旧 ContextRing。
	useLayoutEffect(() => {
		// 离开上一个会话：拆掉旧订阅并作废在途水合，旧会话后续的事件不能写回新页面。
		releaseActiveSessionStream();
		// 会话对象只是发送路由，不改变当前新会话的草稿身份。这样切换普通
		// 对话、单 Agent 与 Team 时，用户正在编辑的正文和附件保持可见。
		switchSessionInputDraftScope(draftKey);
		setPromptAttachment(null);
		// 旧 attachedImages 链路兜底清空（正文 token 已由草稿文本恢复）。
		setAttachedImages([]);
		// 释放一次性的插件 prompt attachment，避免带进新会话。
		// 清空 input-action / 知识检索工作集，并关掉 hardIsolation contribution mode。
		// 各既有会话的持久化状态仍在 sessionInputActionStateMap，切回可恢复。
		applyInputActionWorkingState(emptySessionInputActionState());
		// 重置输入栏 action 的两道可见性闸门，避免继承上个会话（如批量任务）的隐藏态：
		// 1) 对话场景置为新建普通对话的默认 "conversation"（与 session.create 落库一致），
		//    否则残留 "batch" 会让 fail-closed 过滤把默认 action 全部隐藏。
		// 2) 激活工具集置 null（未知 → 按 scope 默认显示），否则残留批量会话的工具集
		//    不含 generate_image，会让 requiresActiveTool 闸门继续隐藏「图像生成」。
		if (!isTeamTarget(targetKey)) setCurrentScenario("conversation");
		setActiveToolNames(null);
		// 清掉上一个会话残留的上下文用量，避免 ContextRing 显示旧会话的百分比。
		setContextUsage(null);
		setCompactionEligibility({ status: "unknown" });
		setIsCompacting(false);
		setRetryProgress(null);
		// 清掉 activeSession，避免 InputBar 的 todo 抽屉等仍读取旧会话状态。
		setActiveSession(null);
		setActiveSessionStreaming(false);
		setPendingSessionCreation(null);
		setPendingSessionOpen(null);
		// 用户主动进入新会话页后，不应在后续刷新/回到根路由时恢复旧会话。
		setLastActiveSession(null);
	}, [
		draftKey,
		setPromptAttachment,
		targetKey,
		setAttachedImages,
		setCurrentScenario,
		setActiveToolNames,
		setContextUsage,
		setCompactionEligibility,
		setIsCompacting,
		setRetryProgress,
		setActiveSession,
		setActiveSessionStreaming,
		setPendingSessionCreation,
		setPendingSessionOpen,
		setLastActiveSession,
	]);

	useEffect(() => {
		setHeaderTitle(t("appShell.routeTitles.chat"));
		setHeaderTitleBadge(contextLabel);
		setHeaderTitleHidden(false);
		return () => {
			setHeaderTitle("");
			setHeaderTitleBadge(null);
			setHeaderTitleHidden(false);
		};
	}, [contextLabel, setHeaderTitle, setHeaderTitleBadge, setHeaderTitleHidden, t]);

	useEffect(() => {
		void window.vetta.window.isAlwaysOnTop().then(setPinned);
	}, []);

	const handleTogglePin = useCallback(async () => {
		const next = await window.vetta.window.toggleAlwaysOnTop();
		setPinned(next);
	}, []);

	const greetingTitle = i18n.t("chat:newSession.greetingDefault");

	return {
		contextBlock,
		activityOpen,
		avatarAutoplay,
		commandPanelExpanded,
		commandPanelShift: commandPanelExpanded && skillItems.length > PANEL_SHIFT_MIN_ITEMS,
		cwd: contextCwd,
		activityPanelCwd: projectSelection.activityPanelCwd,
		activityPanelScenario,
		greetingTitle,
		heroIdentity,
		isShort,
		mounted,
		onAbort: abortMessage,
		onCommandPanelExpandedChange: setCommandPanelExpanded,
		onSelectPendingProject: projectSelection.selectPendingProject,
		onSelectProject: projectSelection.selectProject,
		onSend: targetStrategies.resolve(targetKey).dispatch,
		onStartGoal: newSessionSend.startGoal,
		onSelectTarget: handleSelectTarget,
		onToggleActivity: handleToggleActivity,
		onTogglePin: handleTogglePin,
		preparingProject,
		projectOptions: projectSelection.options,
		projectSelection: projectSelection.selection,
		projectTakenNames: projectSelection.takenNames,
		targetKey,
		worktree,
		teamComposer: { model: teamDraft.model, actions: teamDraft.actions },
		panelTitle: activityOpen ? t("chat:chatView.panelButton.open") : t("chat:chatView.panelButton.closed"),
		pinTitle: pinned ? t("chat:chatView.pinButton.pinned") : t("chat:chatView.pinButton.unpinned"),
		pinned,
		subtitle: i18n.t("chat:newSession.subtitle"),
	};
}
