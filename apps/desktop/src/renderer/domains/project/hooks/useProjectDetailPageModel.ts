import { useScheduledTasks } from "@domains/scheduler/hooks/useScheduledTasks";
import { resolveConversationScenario } from "@shared/lib/conversation-scenario";
import { isMac } from "@shared/lib/platform";
import { pathBasename } from "@shared/lib/utils";
import { useShortcutScope } from "@shared/shortcuts";
import {
	activityPanelOpenAtom,
	automationSessionLinksAtom,
	batchProjectsAtom,
	busySessionPathsAtom,
	confirmDialogAtom,
	defaultConversationCwdAtom,
	pageHeaderTitleHiddenAtom,
	pinnedSessionPathsAtom,
	projectsAtom,
	resolvedThemeAtom,
	runningTaskIdsAtom,
	type SessionInfo,
	scheduledTasksAtom,
	selectedTaskIdAtom,
	sessionDisplayLabel,
	sessionsMapAtom,
} from "@shared/store/atoms";
import { useNavigate, useParams } from "@tanstack/react-router";
import type { ConversationScenario } from "@vetta-org/plugin-sdk";
import type { ProjectDetailHeaderActionsProps, ProjectDetailPageViewProps } from "@vetta-org/theme-ui/project";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isAutomationOutputSession } from "../services/automation-session-groups";
import { resolveSessionOpenTarget } from "./session-open-target";

type SaveStatus = "idle" | "saving" | "saved" | "error";

function formatDate(ts: number, locale: string): string {
	const d = new Date(ts);
	return d.toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" });
}

function getProjectTypeKey(project: { type: "normal" | "batch" } | undefined): "detail.typeBatch" | null {
	if (!project) return null;
	if (project.type === "batch") return "detail.typeBatch";
	return null;
}

function useProjectDetail(cwd: string) {
	const projects = useAtomValue(projectsAtom);
	const sessionsMap = useAtomValue(sessionsMapAtom);
	const batchProjects = useAtomValue(batchProjectsAtom);
	const sessions = sessionsMap.get(cwd) ?? [];

	const bp = batchProjects.find((b) => b.id === cwd);
	if (bp) {
		const project = projects.find((p) => p.cwd === cwd) ?? {
			cwd,
			name: bp.name,
			sessionCount: 0,
			type: "batch" as const,
		};
		const count = bp.tasks.filter((t) => t.sessionPath).length;
		return { project, sessions, sessionCount: count, batchProject: bp };
	}

	const project = projects.find((p) => p.cwd === cwd);
	return { project, sessions, sessionCount: sessions.length, batchProject: null };
}

export function useProjectInstruction(cwd: string, filename: "AGENTS.md" | "CLAUDE.md", enabled: boolean) {
	const [content, setContent] = useState("");
	const [original, setOriginal] = useState("");
	const [loading, setLoading] = useState(enabled);
	const [loadedPath, setLoadedPath] = useState<string | null>(null);
	const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
	const loadRequest = useRef(0);
	const saveRequest = useRef(0);
	const filePath = `${cwd}/${filename}`;

	useEffect(() => {
		if (!enabled || loadedPath === filePath) return;
		const request = ++loadRequest.current;
		setSaveStatus("idle");
		saveRequest.current++;
		setLoading(true);
		void window.vetta.fs
			.readFile(filePath)
			.then(
				(result) => {
					if (request !== loadRequest.current) return;
					setContent(result.content);
					setOriginal(result.content);
				},
				() => {
					if (request !== loadRequest.current) return;
					setContent("");
					setOriginal("");
				},
			)
			.finally(() => {
				if (request !== loadRequest.current) return;
				setLoadedPath(filePath);
				setLoading(false);
			});
		return () => {
			loadRequest.current++;
		};
	}, [enabled, filePath, loadedPath]);

	const save = useCallback(async () => {
		const request = ++saveRequest.current;
		setSaveStatus("saving");
		try {
			await window.vetta.fs.writeFile(filePath, content);
			if (request !== saveRequest.current) return;
			setOriginal(content);
			setSaveStatus("saved");
		} catch {
			if (request === saveRequest.current) setSaveStatus("error");
		}
	}, [filePath, content]);

	return {
		content,
		setContent,
		loading: loading || loadedPath !== filePath,
		save,
		saveStatus,
		isDirty: content !== original,
	};
}

function useCreatedAt(cwd: string) {
	const [createdAt, setCreatedAt] = useState<number | null>(null);

	useEffect(() => {
		void window.vetta.fs.stat(cwd).then((result) => {
			if (result) setCreatedAt(result.createdAt);
		});
	}, [cwd]);

	return createdAt;
}

export interface ProjectDetailPageModel extends Omit<ProjectDetailPageViewProps, "activityPanel" | "batchSection"> {
	/** 页头右侧按钮组；引用稳定，编辑项目说明时不会反复改写页头插槽。 */
	headerActions: ProjectDetailHeaderActionsProps;
	batchProject: ReturnType<typeof useProjectDetail>["batchProject"];
	decodedCwd: string;
	isBatch: boolean;
	projectType: "normal" | "batch" | undefined;
	/** 活动面板的对话场景：由项目自身推导，不继承上一个会话残留的全局场景。 */
	activityPanelScenario: ConversationScenario;
}

export function useProjectDetailPageModel(
	onOpenSession: (cwd: string, path?: string) => Promise<void>,
): ProjectDetailPageModel {
	const { t, i18n } = useTranslation("project");
	const dateLocale = i18n.language === "zh" ? "zh-CN" : "en-US";
	const { cwd } = useParams({ strict: false }) as { cwd: string };
	const decodedCwd = decodeURIComponent(cwd);

	const { project, sessions, sessionCount, batchProject } = useProjectDetail(decodedCwd);
	const createdAt = useCreatedAt(decodedCwd);
	const [activeDocument, setActiveDocument] = useState<"AGENTS.md" | "CLAUDE.md">("AGENTS.md");
	const [mode, setMode] = useState<"edit" | "preview">("preview");
	const theme = useAtomValue(resolvedThemeAtom);
	const pinnedSessions = useAtomValue(pinnedSessionPathsAtom);
	const agents = useProjectInstruction(decodedCwd, "AGENTS.md", true);
	const claude = useProjectInstruction(decodedCwd, "CLAUDE.md", activeDocument === "CLAUDE.md");
	const currentInstruction = activeDocument === "AGENTS.md" ? agents : claude;
	const { content, setContent, loading, save, saveStatus, isDirty } = currentInstruction;
	const runningPaths = useAtomValue(busySessionPathsAtom);
	const runningTaskIds = useAtomValue(runningTaskIdsAtom);
	const scheduledTasks = useAtomValue(scheduledTasksAtom);
	// 任务列表只在自动化页等处才会载入；详情页直接进来时 atom 还是空的，得自己拉一次。
	const { refreshTasks } = useScheduledTasks();
	useEffect(() => {
		void refreshTasks();
	}, [refreshTasks]);
	const automationLinks = useAtomValue(automationSessionLinksAtom);
	const setSelectedTaskId = useSetAtom(selectedTaskIdAtom);
	useEffect(() => {
		if (!decodedCwd) return;
		setActiveDocument("AGENTS.md");
	}, [decodedCwd]);
	const textareaRef = useRef<HTMLTextAreaElement>(null);
	const [activityOpen, setActivityOpen] = useAtom(activityPanelOpenAtom);
	const setConfirm = useSetAtom(confirmDialogAtom);
	const setHeaderTitleHidden = useSetAtom(pageHeaderTitleHiddenAtom);
	const [editorFocused, setEditorFocused] = useState(false);
	const navigate = useNavigate();

	useEffect(() => {
		setHeaderTitleHidden(true);
		return () => setHeaderTitleHidden(false);
	}, [setHeaderTitleHidden]);

	const displayName = project?.name ?? pathBasename(decodedCwd);
	const isBatch = !!batchProject;
	const projectTypeKey = getProjectTypeKey(project);
	const projectTypeLabel = projectTypeKey ? t(projectTypeKey) : null;
	// 项目详情页没有自己的会话，全局 currentScenarioAtom 可能是 null（插件 tab 全部被
	// fail-closed 过滤）或上一个会话残留的场景；按项目本身推导才稳定。
	const defaultConversationCwd = useAtomValue(defaultConversationCwdAtom);
	const activityPanelScenario = useMemo(
		() =>
			resolveConversationScenario({
				cwd: decodedCwd,
				defaultConversationCwd,
				batch: isBatch,
				projectType: project?.type,
			}),
		[decodedCwd, defaultConversationCwd, isBatch, project?.type],
	);
	const exportable = project?.type === "normal" || project?.type === "batch" || isBatch;
	const recentSessions: ProjectDetailPageViewProps["recentSessions"] = useMemo(
		() =>
			sessions
				// 「每次新建会话」的自动化产物归「自动化」栏；same-session 的固定会话用户会接着聊，仍算会话。
				.filter((session) => !isAutomationOutputSession(session.path, automationLinks))
				.filter((session) => resolveSessionOpenTarget([session], session.path) !== "unavailable")
				.slice()
				.sort((a, b) => {
					const pinA = pinnedSessions.get(a.path) ?? 0;
					const pinB = pinnedSessions.get(b.path) ?? 0;
					if (pinA !== pinB) return pinB - pinA;
					return b.modifiedAt - a.modifiedAt;
				})
				.slice(0, 5)
				.map((session) => ({
					path: session.path,
					label: sessionDisplayLabel(session),
					date: formatDate(session.modifiedAt, dateLocale),
					running: runningPaths.has(session.path),
					pinned: pinnedSessions.has(session.path),
				})),
		[sessions, dateLocale, runningPaths, pinnedSessions, automationLinks],
	);
	const projectTasks = useMemo(
		() => scheduledTasks.filter((task) => task.runTarget.projectCwd === decodedCwd),
		[scheduledTasks, decodedCwd],
	);
	const automations: ProjectDetailPageViewProps["automations"] = useMemo(
		() =>
			projectTasks
				.slice()
				.sort((a, b) => {
					const runA = Number(runningTaskIds.has(a.id));
					const runB = Number(runningTaskIds.has(b.id));
					if (runA !== runB) return runB - runA;
					if (a.enabled !== b.enabled) return Number(b.enabled) - Number(a.enabled);
					return (b.lastRunAt ?? 0) - (a.lastRunAt ?? 0);
				})
				.slice(0, 5)
				.map((task) => ({
					id: task.id,
					name: task.name,
					date: task.lastRunAt ? formatDate(task.lastRunAt, dateLocale) : null,
					disabled: !task.enabled,
					running: runningTaskIds.has(task.id),
				})),
		[projectTasks, runningTaskIds, dateLocale],
	);
	const runningSessionCount = sessions.reduce((count, session) => count + Number(runningPaths.has(session.path)), 0);
	const runningTaskCount = projectTasks.reduce((count, task) => count + Number(runningTaskIds.has(task.id)), 0);

	const handleExportProject = useCallback(() => {
		setConfirm({
			title: t("exportDialog.title"),
			message: t("exportDialog.message", { name: displayName }),
			confirmLabel: t("exportDialog.confirm"),
			variant: "default",
			onConfirm: async () => {
				const result = await window.vetta.project.export(decodedCwd);
				if (result && "error" in result) {
					setConfirm({
						title: t("exportDialog.failedTitle"),
						message: result.error.message,
						confirmLabel: t("exportDialog.failedConfirm"),
						variant: "danger",
						onConfirm: () => {},
					});
				}
			},
		});
	}, [decodedCwd, displayName, setConfirm, t]);

	const handleNewSession = useCallback(() => {
		void navigate({ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(decodedCwd) } });
	}, [decodedCwd, navigate]);
	const handleShowInFolder = useCallback(() => {
		void window.vetta.shell.showInFolder(decodedCwd);
	}, [decodedCwd]);
	const handleToggleActivity = useCallback(() => setActivityOpen((open) => !open), [setActivityOpen]);
	const headerActions = useMemo<ProjectDetailHeaderActionsProps>(
		() => ({
			activityOpen,
			exportable,
			labels: {
				showInFolderTitle: isMac ? t("detail.showInFinder") : t("detail.showInExplorer"),
				exportTitle: t("detail.exportTitle"),
				newSession: t("detail.newSession"),
				closeActivityPanel: t("detail.closeActivityPanel"),
				openActivityPanel: t("detail.openActivityPanel"),
			},
			onExport: handleExportProject,
			onNewSession: handleNewSession,
			onShowInFolder: handleShowInFolder,
			onToggleActivity: handleToggleActivity,
		}),
		[activityOpen, exportable, handleExportProject, handleNewSession, handleShowInFolder, handleToggleActivity, t],
	);

	useShortcutScope({
		id: "surface:project-detail-editor",
		kind: "surface",
		active: true,
		exclusive: false,
		bindings: [
			{
				key: "mod+s",
				run: () => {
					if (isDirty) void save();
				},
			},
		],
	});

	return {
		headerActions,
		activeDocument,
		mode,
		onModeChange: setMode,
		theme,
		recentSessions,
		automations,
		runningSessionCount,
		runningTaskCount,
		batchProject,
		content,
		createdAtLabel: createdAt ? formatDate(createdAt, dateLocale) : null,
		cwd: decodedCwd,
		decodedCwd,
		displayName,
		editorFocused,
		isBatch,
		isDirty,
		labels: {
			showInFolderTitle: isMac ? t("detail.showInFinder") : t("detail.showInExplorer"),
			persona: t("detail.persona"),
			unsavedChanges: t("detail.unsavedChanges"),
			saved: t("detail.saved"),
			saveFailed: t("detail.saveFailed"),
			save: t("detail.save"),
			editorPlaceholder: t("detail.editorPlaceholderFile", { file: activeDocument }),
			agentsMdHint: t("detail.agentsMdHint"),
			quickSave: t("detail.quickSave"),
			saveShortcut: isMac ? "⌘+S" : "Ctrl+S",
			recentSessionsTitle: t("detail.recentSessions.title"),
			recentSessionsEmpty: t("detail.recentSessions.empty"),
			startFirst: t("detail.recentSessions.startFirst"),
			running: t("detail.runtime.runningSessions", { count: runningSessionCount }),
			runningTasks: t("detail.runtime.runningTasks", { count: runningTaskCount }),
			automationsTitle: t("detail.automations.title"),
			automationsViewAll: t("detail.automations.viewAll"),
			automationsDisabled: t("detail.automations.disabled"),
			automationsNeverRun: t("detail.automations.neverRun"),
			contextTitle: t("detail.context.title"),
			claudeHint: t("detail.claudeMdHint"),
			previewMode: t("detail.previewMode"),
			editMode: t("detail.editMode"),
			emptyFileTitle: t("detail.emptyFileTitle", { file: activeDocument }),
			emptyFileHint: t("detail.emptyFileHint"),
			startEditing: t("detail.startEditing"),
		},
		loading,
		activityPanelScenario,
		projectType: project?.type,
		projectTypeLabel,
		saveStatus,
		sessionCountLabel: t("detail.sessionCount", { count: sessionCount }),
		taskCountLabel: isBatch ? t("detail.taskCount", { count: batchProject.tasks.length }) : null,
		textareaRef,
		onDocumentChange: setActiveDocument,
		onOpenRecentSession: (path: string) => {
			const session = sessions.find((item: SessionInfo) => item.path === path);
			if (!session) return;
			if (resolveSessionOpenTarget(sessions, path) === "viewer") {
				void navigate({ to: "/viewer/$path", params: { path: encodeURIComponent(path) } });
			} else {
				void onOpenSession(decodedCwd, path);
			}
		},
		onOpenAutomation: (taskId: string) => {
			setSelectedTaskId(taskId);
			void navigate({ to: "/automation" });
		},
		onOpenAllAutomations: () => {
			void navigate({ to: "/automation" });
		},
		onContentChange: setContent,
		onEditorBlur: () => setEditorFocused(false),
		onEditorFocus: () => setEditorFocused(true),
		onSave: () => {
			void save();
		},
		onShowInFolder: handleShowInFolder,
	};
}
