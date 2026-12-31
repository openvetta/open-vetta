import { Button, cn } from "@vetta-org/ui";
import { AnimatePresence, motion } from "motion/react";
import { useState, type JSX, type ReactNode, type RefObject } from "react";
import { MarkdownPreviewView } from "../activity/MarkdownPreviewView";
import { settingRowDividerClass } from "../settings/SettingChrome";
import { ScrollArea } from "../shared/ScrollArea";


export type ProjectDetailSaveStatus = "idle" | "saving" | "saved" | "error";

export interface ProjectDetailPageViewLabels {
	showInFolderTitle: string;
	persona: string;
	unsavedChanges: string;
	saved: string;
	saveFailed: string;
	save: string;
	editorPlaceholder: string;
	agentsMdHint: string;
	quickSave: string;
	saveShortcut: string;
	recentSessionsTitle: string;
	recentSessionsEmpty: string;
	startFirst: string;
	running: string;
	runningTasks: string;
	automationsTitle: string;
	automationsViewAll: string;
	automationsDisabled: string;
	automationsNeverRun: string;
	contextTitle: string;
	claudeHint: string;
	previewMode: string;
	editMode: string;
	emptyFileTitle: string;
	emptyFileHint: string;
	startEditing: string;
}

export interface ProjectDetailRecentSession {
	path: string;
	label: string;
	date: string;
	pinned?: boolean;
	running: boolean;
}
export interface ProjectDetailAutomation {
	id: string;
	name: string;
	/** 最近一次运行时间（已格式化）；从未运行为 null。 */
	date: string | null;
	disabled: boolean;
	running: boolean;
}

/** 远程（SSH / WSL）项目所在的主机。 */
export interface ProjectDetailRemoteHost {
	label: string;
	/** 连接目标，如 `user@host:2222`；与主机名相同或未知时不传。 */
	target?: string | null;
	/** 连接状态；还没查到时不传。 */
	status?: { tone: "connected" | "connecting" | "unreachable" | "idle"; label: string } | null;
	/** 点主机名打开主机设置。 */
	openTitle: string;
	onOpen: () => void;
}

const REMOTE_STATUS_DOT = {
	connected: "bg-emerald-500",
	connecting: "bg-amber-400",
	unreachable: "bg-destructive",
	idle: "bg-muted-foreground/40",
} as const;

export interface ProjectDetailPageViewProps {
	/** Host ActivityPanel. */
	activityPanel: ReactNode;
	/** Host BatchQueueStatus section body (already wrapped or raw). */
	batchSection: ReactNode | null;
	/** 最近会话之后、项目说明之前的一块；Git 项目放 worktree 管理区。 */
	worktreeSection?: ReactNode;
	content: string;
	activeDocument: "AGENTS.md" | "CLAUDE.md";
	mode?: "edit" | "preview";
	onModeChange?: (mode: "edit" | "preview") => void;
	theme?: "light" | "dark";
	recentSessions: readonly ProjectDetailRecentSession[];
	automations: readonly ProjectDetailAutomation[];
	runningSessionCount: number;
	runningTaskCount: number;
	createdAtLabel: string | null;
	/** 显示用的路径；远程项目传远端路径。 */
	cwd: string;
	/** 远程项目传入：标题下多一行主机信息，路径不再是「在文件夹中显示」的按钮。 */
	remote?: ProjectDetailRemoteHost | null;
	displayName: string;
	editorFocused: boolean;
	isDirty: boolean;
	labels: ProjectDetailPageViewLabels;
	loading: boolean;
	onContentChange: (value: string) => void;
	onEditorBlur: () => void;
	onEditorFocus: () => void;
	onSave: () => void;
	onShowInFolder: () => void;
	onDocumentChange: (file: "AGENTS.md" | "CLAUDE.md") => void;
	onOpenRecentSession: (path: string) => void;
	onOpenAutomation: (taskId: string) => void;
	onOpenAllAutomations: () => void;
	projectTypeLabel: string | null;
	saveStatus: ProjectDetailSaveStatus;
	sessionCountLabel: string;
	taskCountLabel: string | null;
	textareaRef: RefObject<HTMLTextAreaElement | null>;
}

export function ProjectDetailPageView({
	mode: controlledMode,
	onModeChange: controlledOnModeChange,
	theme = "dark",
	activityPanel,
	batchSection,
	worktreeSection,
	activeDocument,
	recentSessions,
	automations,
	runningSessionCount,
	runningTaskCount,
	content,
	createdAtLabel,
	cwd,
	remote,
	displayName,
	editorFocused,
	isDirty,
	labels,
	loading,
	onContentChange,
	onEditorBlur,
	onEditorFocus,
	onSave,
	onShowInFolder,
	onDocumentChange,
	onOpenRecentSession,
	onOpenAutomation,
	onOpenAllAutomations,
	projectTypeLabel,
	saveStatus,
	sessionCountLabel,
	taskCountLabel,
	textareaRef,
}: ProjectDetailPageViewProps): JSX.Element {
	const [internalMode, setInternalMode] = useState<"edit" | "preview">("preview");
	const [listTab, setListTab] = useState<"sessions" | "automations">("sessions");
	const hasSessions = recentSessions.length > 0;
	const hasAutomations = automations.length > 0;
	// 两栏都有才出 tab；只有其一时直接显示它，tab 记忆值失效也不会落到空栏。
	const showAutomations = hasAutomations && (!hasSessions || listTab === "automations");
	const currentMode = controlledMode ?? internalMode;
	const setMode = controlledOnModeChange ?? setInternalMode;
	const metrics = [
		{ icon: "icon-[solar--chat-round-line-linear]", value: sessionCountLabel },
		createdAtLabel ? { icon: "icon-[solar--calendar-linear]", value: createdAtLabel } : null,
		taskCountLabel ? { icon: "icon-[solar--layers-linear]", value: taskCountLabel } : null,
	].filter((item): item is { icon: string; value: string } => item != null);

	return (
		<div className="flex h-full w-full flex-col overflow-hidden">
			{/* 沉浸式顶栏（main[data-header-overlay]）浮在内容上：整行先让出顶栏高度，活动面板从顶栏下方开始；
			    主栏再用负 margin 抵回去，让内容能滚到顶栏底下渐隐。 */}
			<div className="flex min-h-0 flex-1 [[data-header-overlay=true]_&]:pt-11">
				{/* @container：按主栏宽度（非视口）响应，Activity 挤窄时也能正确折叠 */}
				<div className="@container isolate flex min-h-0 min-w-0 flex-1 flex-col [[data-header-overlay=true]_&]:-mt-11">
					{/* 下方还有内容时底边渐隐；顶边由吸顶标题自己渐隐。
					    滚动条轨道让开吸顶标题区（顶栏 + 项目名 + 路径，约 7rem），滑块在最顶部时不会顶到窗口上沿。 */}
					<ScrollArea
						fadeSize={48}
						scrollbarInsetTop="7rem"
						scrollbarInsetBottom="0.5rem"
						className="flex min-h-0 flex-1 flex-col"
					>
						<header className="sticky top-0 isolate z-20 shrink-0 px-4 pb-7 pt-1 @md:px-8 [[data-header-overlay=true]_&]:pt-13">
							{/* 标题与路径背后保持实底，只在它们下方那段留白里渐隐，滚上来的内容不会和文字叠在一起。 */}
							<div
								aria-hidden
								className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,var(--background)_calc(100%-1.75rem),transparent)]"
							/>
							<div className="mb-1 flex min-w-0 items-center gap-2">
								<h1
									className="min-w-0 truncate text-[20px] font-bold leading-tight tracking-tight text-foreground @md:text-[26px]"
									title={displayName}
								>
									{displayName}
								</h1>
								<AnimatePresence mode="popLayout">
									{projectTypeLabel && (
										<motion.span
											key={projectTypeLabel}
											initial={{ opacity: 0, scale: 0.9 }}
											animate={{ opacity: 1, scale: 1 }}
											exit={{ opacity: 0, scale: 0.9 }}
											transition={{ type: "spring", stiffness: 400, damping: 28 }}
											className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary"
										>
											<span className="h-1 w-1 rounded-full bg-primary" />
											{projectTypeLabel}
										</motion.span>
									)}
								</AnimatePresence>
							</div>

							{remote ? (
								<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-muted-foreground">
									<button
										type="button"
										onClick={remote.onOpen}
										title={remote.openTitle}
										className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-0.5 py-0.5 transition-colors hover:bg-accent/60 hover:text-foreground"
									>
										<span aria-hidden className="icon-[solar--server-2-linear] h-3.5 w-3.5 shrink-0 text-primary" />
										<span className="min-w-0 truncate font-medium text-foreground">{remote.label}</span>
										{remote.target ? <span className="min-w-0 truncate">{remote.target}</span> : null}
									</button>
									{remote.status ? (
										<span className="inline-flex shrink-0 items-center gap-1.5">
											<span
												aria-hidden
												className={cn("h-1.5 w-1.5 rounded-full", REMOTE_STATUS_DOT[remote.status.tone])}
											/>
											{remote.status.label}
										</span>
									) : null}
									<span
										title={cwd}
										className="inline-flex max-w-full min-w-0 select-text items-center gap-1.5 font-mono text-[11px] text-muted-foreground/70"
									>
										<span aria-hidden className="icon-[solar--folder-open-linear] h-3 w-3 shrink-0 opacity-70" />
										<span className="min-w-0 truncate">{cwd}</span>
									</span>
								</div>
							) : (
								<button
									type="button"
									onClick={onShowInFolder}
									title={labels.showInFolderTitle}
									className="group inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-0.5 py-0.5 font-mono text-[11px] text-muted-foreground/55 transition-colors hover:bg-accent/60 hover:text-foreground"
								>
									<span className="icon-[solar--folder-open-linear] h-3 w-3 shrink-0 opacity-70 group-hover:opacity-100" />
									<span className="min-w-0 truncate">{cwd}</span>
								</button>
							)}
						</header>

						{metrics.length > 0 && (
							<div className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 px-4 pb-8 @md:px-8">
								{metrics.map((item, index) => (
									<span
										key={item.value}
										className="inline-flex max-w-full items-center gap-1.5 text-[11.5px] text-muted-foreground/70"
									>
										{index > 0 && (
											<span className="mr-0.5 h-3 w-px shrink-0 bg-border/50" aria-hidden />
										)}
										<span className={cn(item.icon, "h-3.5 w-3.5 shrink-0 opacity-60")} />
										<span className="min-w-0 truncate whitespace-nowrap tabular-nums">
											{item.value}
										</span>
									</span>
								))}
							</div>
						)}

						{batchSection}

						{/* ── Recent Sessions / Automations（有自动化时用 tab 切换）──────── */}
						{(hasSessions || hasAutomations) && (
							<div className="w-full px-4 pb-8 @md:px-8">
								<section aria-label={showAutomations ? labels.automationsTitle : labels.recentSessionsTitle}>
									<div className="mb-2 flex items-center justify-between">
										{hasSessions && hasAutomations ? (
											<div role="tablist" aria-label={labels.recentSessionsTitle} className="flex gap-1.5">
												{(["sessions", "automations"] as const).map((key) => (
													<button
														key={key}
														type="button"
														role="tab"
														aria-selected={(key === "automations") === showAutomations}
														onClick={() => setListTab(key)}
														className={cn(
															"rounded-full px-3 py-1 text-[12px] transition-colors focus-visible:outline-1 focus-visible:outline-ring",
															(key === "automations") === showAutomations
																? "bg-accent font-semibold text-foreground"
																: "text-muted-foreground/60 hover:text-foreground"
														)}
													>
														{key === "sessions" ? labels.recentSessionsTitle : labels.automationsTitle}
													</button>
												))}
											</div>
										) : (
											<h2 className="text-[13px] font-medium tracking-wide text-muted-foreground/80">
												{showAutomations ? labels.automationsTitle : labels.recentSessionsTitle}
											</h2>
										)}
										{showAutomations ? (
											<div className="flex items-center gap-3">
												{runningTaskCount > 0 && (
													<span className="flex items-center gap-1.5 text-[11px] text-muted-foreground/60">
														<span className="vetta-live-dot h-1.5 w-1.5 rounded-full bg-emerald-500/80" />
														{labels.runningTasks}
													</span>
												)}
												<button
													type="button"
													onClick={onOpenAllAutomations}
													className="text-[11px] text-muted-foreground/60 transition-colors hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring"
												>
													{labels.automationsViewAll}
												</button>
											</div>
										) : (
											runningSessionCount > 0 && (
												<span className="flex items-center gap-1.5 text-[11px] text-muted-foreground/60">
													<span className="vetta-live-dot h-1.5 w-1.5 rounded-full bg-emerald-500/80" />
													{labels.running}
												</span>
											)
										)}
									</div>

									{showAutomations ? (
										<>
									<div className="flex flex-col overflow-hidden rounded-xl bg-accent/30">
										{automations.map((task) => (
											<button
												key={task.id}
												type="button"
												onClick={() => onOpenAutomation(task.id)}
												className={cn(
													"group relative flex w-full items-center justify-between gap-4 px-3.5 py-2.5 text-left transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring",
													settingRowDividerClass,
												)}
											>
												<div className="flex min-w-0 flex-1 items-center gap-2.5">
													{task.running ? (
														<span className="relative flex h-2 w-2 shrink-0">
															<span className="absolute inline-flex vetta-live-ping h-full w-full rounded-full bg-emerald-400 opacity-0" />
															<span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
														</span>
													) : (
														<span className="icon-[solar--clock-circle-linear] h-3.5 w-3.5 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-foreground/70" aria-hidden />
													)}
													<span className={cn("min-w-0 truncate text-[13px] transition-colors group-hover:text-foreground", task.disabled ? "text-foreground/50" : "text-foreground/90")}>
														{task.name}
													</span>
													{task.disabled && (
														<span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground/70">
															{labels.automationsDisabled}
														</span>
													)}
												</div>
												<div className="flex shrink-0 items-center gap-2">
													<time className="font-mono text-[11px] text-muted-foreground/50 transition-colors group-hover:text-muted-foreground/75">
														{task.date ?? labels.automationsNeverRun}
													</time>
													<span className="icon-[solar--alt-arrow-right-linear] h-3.5 w-3.5 text-muted-foreground/30 opacity-0 transition-all -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0" aria-hidden />
												</div>
											</button>
										))}
									</div>
										</>
									) : (
										<>
									<div className="flex flex-col overflow-hidden rounded-xl bg-accent/30">
										{recentSessions.map((session) => (
											<button
												key={session.path}
												type="button"
												onClick={() => onOpenRecentSession(session.path)}
												className={cn(
													"group relative flex w-full items-center justify-between gap-4 px-3.5 py-2.5 text-left transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring",
													settingRowDividerClass,
												)}
											>
												<div className="flex min-w-0 flex-1 items-center gap-2.5">
													{session.running ? (
														<span className="relative flex h-2 w-2 shrink-0">
															<span className="absolute inline-flex vetta-live-ping h-full w-full rounded-full bg-emerald-400 opacity-0" />
															<span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
														</span>
													) : session.pinned ? (
														<span className="icon-[solar--pin-linear] h-3.5 w-3.5 shrink-0 text-primary/70" />
													) : (
														<span className="icon-[solar--chat-round-line-linear] h-3.5 w-3.5 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-foreground/70" aria-hidden />
													)}
													<span className="min-w-0 truncate text-[13px] text-foreground/90 transition-colors group-hover:text-foreground">
														{session.label}
													</span>
												</div>
												<div className="flex shrink-0 items-center gap-2">
													<time className="font-mono text-[11px] text-muted-foreground/50 transition-colors group-hover:text-muted-foreground/75">
														{session.date}
													</time>
													<span className="icon-[solar--alt-arrow-right-linear] h-3.5 w-3.5 text-muted-foreground/30 opacity-0 transition-all -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0" aria-hidden />
												</div>
											</button>
										))}
									</div>
										</>
									)}
								</section>
							</div>
						)}

						{worktreeSection}

						{/* ── Project Instructions ─────────────────────────────── */}
						<section className="flex w-full flex-col px-4 pb-12 @md:px-8">
							{/* Header controls: Document switch & Mode switch */}
							<div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 pb-4">
								<div className="flex flex-col gap-2">
									<h2 className="text-[13px] font-medium tracking-wide text-muted-foreground/80">
										{labels.contextTitle}
									</h2>
									<div role="tablist" aria-label={labels.contextTitle} className="flex gap-1.5">
										{(["AGENTS.md", "CLAUDE.md"] as const).map((file) => (
											<button
												key={file}
												type="button"
												role="tab"
												id={`project-context-${file}`}
												aria-controls="project-context-panel"
												aria-selected={activeDocument === file}
												onClick={() => onDocumentChange(file)}
												className={cn(
													"rounded-full px-3 py-1 font-mono text-[12px] transition-colors focus-visible:outline-1 focus-visible:outline-ring",
													activeDocument === file
														? "bg-accent font-semibold text-foreground"
														: "text-muted-foreground/60 hover:text-foreground"
												)}
											>
												{file}
											</button>
										))}
									</div>
								</div>

								{/* Right toolbar: Preview/Edit toggle + Save button */}
								<div className="flex items-center gap-2">
									<div className="flex items-center gap-1 rounded-md bg-accent/30 p-0.5 text-[11px]">
										<button
											type="button"
											onClick={() => setMode("preview")}
											className={cn(
												"rounded px-2 py-0.5 font-medium transition-colors",
												currentMode === "preview"
													? "bg-background text-foreground shadow-xs"
													: "text-muted-foreground/60 hover:text-foreground"
											)}
										>
											{labels.previewMode}
										</button>
										<button
											type="button"
											onClick={() => setMode("edit")}
											className={cn(
												"rounded px-2 py-0.5 font-medium transition-colors",
												currentMode === "edit"
													? "bg-background text-foreground shadow-xs"
													: "text-muted-foreground/60 hover:text-foreground"
											)}
										>
											{labels.editMode}
										</button>
									</div>

									{currentMode === "edit" && (
										<div className="flex items-center gap-1.5 ml-1">
											<AnimatePresence mode="popLayout">
												{saveStatus === "saved" && (
													<motion.span
														key="saved"
														initial={{ opacity: 0, x: 4 }}
														animate={{ opacity: 1, x: 0 }}
														exit={{ opacity: 0, x: 4 }}
														className="flex items-center gap-1 text-[11px] font-medium text-emerald-500"
													>
														<span className="icon-[mdi--check-circle] h-3.5 w-3.5" />
														<span className="hidden @min-[22rem]:inline">{labels.saved}</span>
													</motion.span>
												)}
												{saveStatus === "error" && (
													<motion.span
														key="error"
														initial={{ opacity: 0, x: 4 }}
														animate={{ opacity: 1, x: 0 }}
														exit={{ opacity: 0, x: 4 }}
														className="flex items-center gap-1 text-[11px] font-medium text-destructive"
														title={labels.saveFailed}
													>
														<span className="icon-[mdi--alert-circle-outline] h-3.5 w-3.5" />
														<span className="hidden @min-[22rem]:inline">{labels.saveFailed}</span>
													</motion.span>
												)}
											</AnimatePresence>
											<Button
												type="button"
												variant={isDirty ? "primary" : "ghost"}
												size="sm"
												onClick={onSave}
												disabled={loading || !isDirty || saveStatus === "saving"}
												aria-label={labels.save}
												className="h-7 px-2.5 text-[11px]"
											>
												{saveStatus === "saving" ? (
													<span className="icon-[mdi--loading] h-3.5 w-3.5 animate-spin" />
												) : (
													<span className="icon-[mdi--content-save-outline] h-3.5 w-3.5" />
												)}
												<span>{labels.save}</span>
											</Button>
										</div>
									)}
								</div>
							</div>

							{/* Document Content View */}
							<div role="tabpanel" id="project-context-panel" aria-labelledby={`project-context-${activeDocument}`}>
								<div className="flex min-h-0 min-w-0 flex-1 flex-col">
									{loading ? (
										<div className="flex flex-1 items-center justify-center py-20">
											<span className="icon-[mdi--loading] h-5 w-5 animate-spin text-primary/50" />
										</div>
									) : currentMode === "preview" ? (
										<div className="min-h-[22rem] py-1">
											{content.trim() ? (
												<div className="prose prose-sm dark:prose-invert max-w-none text-foreground/90 font-sans leading-relaxed">
													<MarkdownPreviewView
														content={content}
														theme={theme}
														className="!px-0 !pt-1 !pb-4"
														onOpenExternal={(href) => window.vetta?.shell?.openExternal?.(href)}
													/>
												</div>
											) : (
												<div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/70 bg-accent/20 px-6 py-12 text-center">
													<span className="icon-[solar--document-add-linear] h-8 w-8 text-muted-foreground/60" aria-hidden />
													<p className="mt-1 text-[14px] font-medium text-foreground/90">{labels.emptyFileTitle}</p>
													<p className="text-[12px] text-muted-foreground">{labels.emptyFileHint}</p>
													<Button size="sm" onClick={() => setMode("edit")} className="mt-3">
														{labels.startEditing}
													</Button>
												</div>
											)}
										</div>
									) : (
										<div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
											<textarea
												aria-label={activeDocument}
												ref={textareaRef}
												value={content}
												onChange={(e) => onContentChange(e.target.value)}
												onFocus={onEditorFocus}
												onBlur={onEditorBlur}
												placeholder={labels.editorPlaceholder}
												spellCheck={false}
												className="min-h-[24rem] h-[32rem] min-w-0 flex-1 resize-y bg-accent/15 rounded-lg p-4 font-mono text-[12.5px] leading-relaxed text-foreground placeholder:text-muted-foreground/40 focus-visible:outline-1 focus-visible:outline-ring"
											/>
										</div>
									)}

									<p className="py-2.5 text-[11px] text-muted-foreground/60">
										{activeDocument === "AGENTS.md" ? labels.agentsMdHint : labels.claudeHint}{" "}
										<span className="whitespace-nowrap font-mono">{labels.saveShortcut}</span>
									</p>
								</div>
							</div>
						</section>
					</ScrollArea>
				</div>
				{activityPanel}
			</div>
		</div>
	);
}
