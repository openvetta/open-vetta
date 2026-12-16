import { cn } from "@shared/lib/utils";
import { sessionsMapAtom } from "@shared/store/project-atoms";
import { StagePickerListView, type StagePickerOptionView } from "@vetta-org/theme-ui/chat/StagePickerListView";
import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { useAtomValue } from "jotai";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectWorktrees } from "@/shared/worktrees-ipc";
import { PROJECT_DIRECTORY, type WorktreeChoice } from "./worktree-launch";

interface NewSessionWorktreeSelectorProps {
	/** 本机 Git 项目的目录；不是时整枚 chip 不出现。 */
	readonly projectCwd: string;
	readonly choice: WorktreeChoice;
	readonly onChange: (choice: WorktreeChoice) => void;
	readonly disabled?: boolean;
	readonly className?: string;
}

const PROJECT_KEY = "project";
const NEW_KEY = "new";
const EXISTING_PREFIX = "worktree:";
const SEARCH_THRESHOLD = 6;

/**
 * 新会话页的分支 chip（ADR-0172）：选这次会话在项目目录、已有的 worktree 还是新建的 worktree 里运行。
 * 只在项目是 Git 仓库时出现；只记下选择，真正建 worktree 要等按下发送。
 */
export function NewSessionWorktreeSelector({
	projectCwd,
	choice,
	onChange,
	disabled = false,
	className,
}: NewSessionWorktreeSelectorProps): JSX.Element | null {
	const { t } = useTranslation("chat");
	const [info, setInfo] = useState<ProjectWorktrees | null>(null);
	const [open, setOpen] = useState(false);
	const [mode, setMode] = useState<"list" | "new">("list");
	const [query, setQuery] = useState("");
	const sessions = useAtomValue(sessionsMapAtom).get(projectCwd);

	const load = useCallback(async () => {
		const next = await window.vetta.worktrees.describeProject(projectCwd).catch(() => null);
		setInfo(next);
		return next;
	}, [projectCwd]);

	useEffect(() => {
		let cancelled = false;
		setInfo(null);
		void window.vetta.worktrees
			.describeProject(projectCwd)
			.catch(() => null)
			.then((next) => {
				if (!cancelled) setInfo(next);
			});
		return () => {
			cancelled = true;
		};
	}, [projectCwd]);

	const handleOpenChange = useCallback(
		(next: boolean) => {
			setOpen(next);
			if (next) void load();
			else {
				setMode("list");
				setQuery("");
			}
		},
		[load],
	);

	const inUse = useMemo(() => {
		const counts = new Map<string, number>();
		for (const session of sessions ?? []) counts.set(session.cwd, (counts.get(session.cwd) ?? 0) + 1);
		return counts;
	}, [sessions]);

	if (!info) return null;

	const currentBranch = info.currentBranch ?? t("newSession.worktree.detached");
	const triggerText =
		choice.kind === "project" ? currentBranch : choice.kind === "new" ? choice.branch : (choice.branch ?? basename(choice.path));
	const triggerIcon = choice.kind === "project" ? "icon-[mdi--source-branch]" : "icon-[mdi--source-fork]";

	const normalizedQuery = query.trim().toLowerCase();
	const existing = info.worktrees
		.filter(
			(worktree) =>
				!normalizedQuery ||
				(worktree.branch ?? "").toLowerCase().includes(normalizedQuery) ||
				worktree.path.toLowerCase().includes(normalizedQuery),
		)
		.map<StagePickerOptionView>((worktree) => {
			const count = inUse.get(worktree.sessionCwd) ?? 0;
			return {
				key: `${EXISTING_PREFIX}${worktree.path}`,
				title: worktree.branch ?? t("newSession.worktree.detached"),
				subtitle:
					count > 0
						? t("newSession.worktree.inUse", { count, path: displayPath(worktree.path) })
						: displayPath(worktree.path),
				icon: "icon-[mdi--source-fork]",
				selected: choice.kind === "existing" && choice.path === worktree.path,
			};
		});

	const handleSelect = (key: string | null) => {
		if (key === null || key === PROJECT_KEY) {
			onChange(PROJECT_DIRECTORY);
			handleOpenChange(false);
			return;
		}
		if (key === NEW_KEY) {
			setMode("new");
			return;
		}
		const path = key.slice(EXISTING_PREFIX.length);
		const worktree = info.worktrees.find((item) => item.path === path);
		if (worktree) onChange({ kind: "existing", path: worktree.path, branch: worktree.branch });
		handleOpenChange(false);
	};

	const label = t("newSession.worktree.triggerTitle");

	return (
		<DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
			<DialogPrimitive.Trigger asChild disabled={disabled}>
				<button
					type="button"
					aria-label={label}
					title={label}
					className={cn(
						"no-drag flex h-7 max-w-[14rem] min-w-0 shrink items-center gap-1.5 rounded-lg bg-muted px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-60 data-[state=open]:bg-accent data-[state=open]:text-foreground dark:bg-card dark:data-[state=open]:bg-accent",
						className,
					)}
				>
					<span className={cn(triggerIcon, "h-3.5 w-3.5 shrink-0")} aria-hidden />
					<span className="min-w-0 truncate">{triggerText}</span>
					{choice.kind === "new" ? (
						<span className="shrink-0 text-[11px] opacity-70">{t("newSession.worktree.newBadge")}</span>
					) : null}
				</button>
			</DialogPrimitive.Trigger>
			<StageDialogContent
				closeLabel={t("newSession.worktree.close")}
				onOpenAutoFocus={(event) => {
					if (mode === "list" && info.worktrees.length < SEARCH_THRESHOLD) event.preventDefault();
				}}
				artwork={
					<>
						<DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
						<DialogPrimitive.Description className="sr-only">
							{t("newSession.worktree.description")}
						</DialogPrimitive.Description>
						{mode === "list" ? (
							<StagePickerListView
								sections={[
									{
										listLabel: t("newSession.worktree.projectDirectory"),
										options: [
											{
												key: PROJECT_KEY,
												title: t("newSession.worktree.projectDirectory"),
												subtitle: currentBranch,
												icon: "icon-[solar--folder-linear]",
												selected: choice.kind === "project",
											},
										],
									},
									...(existing.length > 0
										? [{ label: t("newSession.worktree.groupExisting"), options: existing }]
										: []),
									{
										listLabel: t("newSession.worktree.newWorktree"),
										options: [
											{
												key: NEW_KEY,
												title: t("newSession.worktree.newWorktree"),
												subtitle:
													choice.kind === "new"
														? t("newSession.worktree.newFrom", { branch: choice.branch, start: choice.startPoint })
														: t("newSession.worktree.newHint"),
												icon: "icon-[mdi--plus]",
												selected: choice.kind === "new",
											},
										],
									},
								]}
								labels={{
									searchPlaceholder: t("newSession.worktree.searchPlaceholder"),
									clear: t("newSession.worktree.projectDirectory"),
									empty: t("newSession.worktree.empty"),
								}}
								searchVisible={info.worktrees.length >= SEARCH_THRESHOLD}
								query={query}
								clearVisible={false}
								onQueryChange={setQuery}
								onSelect={handleSelect}
							/>
						) : (
							<NewWorktreeForm
								info={info}
								initial={choice.kind === "new" ? choice : undefined}
								onBack={() => setMode("list")}
								onConfirm={(next) => {
									onChange(next);
									handleOpenChange(false);
								}}
							/>
						)}
					</>
				}
			/>
		</DialogPrimitive.Root>
	);
}

/** 新建 worktree：只填分支名和起点，单行胶囊，按回车确定。 */
function NewWorktreeForm({
	info,
	initial,
	onBack,
	onConfirm,
}: {
	readonly info: ProjectWorktrees;
	readonly initial?: { branch: string; startPoint: string };
	readonly onBack: () => void;
	readonly onConfirm: (choice: WorktreeChoice) => void;
}): JSX.Element {
	const { t } = useTranslation("chat");
	const [branch, setBranch] = useState(initial?.branch ?? info.suggestedBranch);
	const [startPoint, setStartPoint] = useState(initial?.startPoint ?? info.currentBranch ?? "HEAD");
	const name = branch.trim();
	const checkedOut = new Set([info.currentBranch, ...info.worktrees.map((worktree) => worktree.branch)]);
	const error = !name
		? null
		: checkedOut.has(name)
			? t("newSession.worktree.branchCheckedOut")
			: /\s|\.\.|[~^:?*[\\]|^[-/.]|[/.]$|\.lock$/.test(name)
				? t("newSession.worktree.branchInvalid")
				: null;
	const existingBranch = info.branches.includes(name);
	const canConfirm = name.length > 0 && error === null;
	const startOptions = info.currentBranch ? info.branches : ["HEAD", ...info.branches];

	const confirm = () => {
		if (canConfirm) onConfirm({ kind: "new", branch: name, startPoint });
	};

	return (
		<div className="flex w-[min(28rem,calc(100vw-4rem))] flex-col gap-5">
			<div className="flex flex-col gap-1">
				<h2 className="text-[20px] font-semibold text-foreground">{t("newSession.worktree.newWorktree")}</h2>
				<p className="text-[13px] text-muted-foreground">{t("newSession.worktree.newDescription")}</p>
			</div>
			<label className="flex flex-col gap-1.5">
				<span className="text-[12px] text-muted-foreground">{t("newSession.worktree.branchLabel")}</span>
				<input
					// biome-ignore lint/a11y/noAutofocus: 这一步只有这一个输入
					autoFocus
					value={branch}
					spellCheck={false}
					onChange={(event) => setBranch(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							confirm();
						}
					}}
					className="h-10 rounded-full bg-muted px-4 font-mono text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-card"
				/>
				<span className={cn("min-h-4 text-[12px]", error ? "text-destructive" : "text-muted-foreground")}>
					{error ?? (existingBranch ? t("newSession.worktree.branchExists") : "")}
				</span>
			</label>
			{existingBranch ? null : (
				<label className="flex flex-col gap-1.5">
					<span className="text-[12px] text-muted-foreground">{t("newSession.worktree.startLabel")}</span>
					<select
						value={startPoint}
						onChange={(event) => setStartPoint(event.target.value)}
						className="h-10 rounded-full bg-muted px-4 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-card"
					>
						{startOptions.map((option) => (
							<option key={option} value={option}>
								{option}
							</option>
						))}
					</select>
				</label>
			)}
			<div className="flex items-center justify-between">
				<button
					type="button"
					onClick={onBack}
					className="text-[13px] text-muted-foreground transition-colors hover:text-foreground"
				>
					{t("newSession.worktree.back")}
				</button>
				<button
					type="button"
					disabled={!canConfirm}
					onClick={confirm}
					className="h-9 rounded-full bg-foreground px-5 text-[13px] font-medium text-background transition-opacity disabled:opacity-40"
				>
					{t("newSession.worktree.confirmNew")}
				</button>
			</div>
		</div>
	);
}

function basename(path: string): string {
	return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** `~/.vetta/worktrees/...` 很长：只留最后两段，悬停看不到也足够认出来。 */
function displayPath(path: string): string {
	const parts = path.split(/[\\/]/).filter(Boolean);
	return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : path;
}
