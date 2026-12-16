import { cn } from "@shared/lib/utils";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectWorktrees } from "@/shared/worktrees-ipc";

export interface NewWorktreeInput {
	/** null：留给 AI 按第一条消息起名。 */
	readonly branch: string | null;
	readonly startPoint: string;
}

interface NewWorktreeFormProps {
	readonly info: ProjectWorktrees;
	readonly initial?: NewWorktreeInput;
	/**
	 * 分支名可以留空交给 AI（新会话页：第一条消息到了再起名）。
	 * 关掉时留空就用预填的随机名（项目页直接建，没有消息可依据）。
	 */
	readonly autoName: boolean;
	/** 标题下的说明；默认讲新会话页的「发送时才创建」。 */
	readonly description?: string;
	readonly busy?: boolean;
	readonly onBack: () => void;
	readonly onConfirm: (input: NewWorktreeInput) => void;
}

const INVALID_BRANCH = /\s|\.\.|[~^:?*[\\]|^[-/.]|[/.]$|\.lock$/;

/** 新建 worktree：只填分支名和起点，单行胶囊，按回车确定。 */
export function NewWorktreeForm({
	info,
	initial,
	autoName,
	description,
	busy = false,
	onBack,
	onConfirm,
}: NewWorktreeFormProps): JSX.Element {
	const { t } = useTranslation("chat");
	const [branch, setBranch] = useState(initial?.branch ?? "");
	const [startPoint, setStartPoint] = useState(initial?.startPoint ?? info.currentBranch ?? "HEAD");
	const name = branch.trim();
	const checkedOut = new Set([info.currentBranch, ...info.worktrees.map((worktree) => worktree.branch)]);
	const error = !name
		? null
		: checkedOut.has(name)
			? t("newSession.worktree.branchCheckedOut")
			: INVALID_BRANCH.test(name)
				? t("newSession.worktree.branchInvalid")
				: null;
	const existingBranch = info.branches.includes(name);
	const canConfirm = error === null && !busy;
	const startOptions = info.currentBranch ? info.branches : ["HEAD", ...info.branches];
	const hint = existingBranch
		? t("newSession.worktree.branchExists")
		: !name && autoName
			? t("newSession.worktree.branchAutoHint")
			: "";

	const confirm = () => {
		if (!canConfirm) return;
		onConfirm({ branch: name || (autoName ? null : info.suggestedBranch), startPoint });
	};

	return (
		<div className="flex w-[min(28rem,calc(100vw-4rem))] flex-col gap-5">
			<div className="flex flex-col gap-1">
				<h2 className="text-[20px] font-semibold text-foreground">{t("newSession.worktree.newWorktree")}</h2>
				<p className="text-[13px] text-muted-foreground">
					{description ?? t("newSession.worktree.newDescription")}
				</p>
			</div>
			<label className="flex flex-col gap-1.5">
				<span className="text-[12px] text-muted-foreground">{t("newSession.worktree.branchLabel")}</span>
				<input
					// biome-ignore lint/a11y/noAutofocus: 这一步只有这一个输入
					autoFocus
					value={branch}
					spellCheck={false}
					placeholder={autoName ? t("newSession.worktree.branchAutoPlaceholder") : info.suggestedBranch}
					onChange={(event) => setBranch(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							confirm();
						}
					}}
					className="h-10 rounded-full bg-muted px-4 font-mono text-[13px] text-foreground outline-none placeholder:font-sans placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring dark:bg-card"
				/>
				<span className={cn("min-h-4 text-[12px]", error ? "text-destructive" : "text-muted-foreground")}>
					{error ?? hint}
				</span>
			</label>
			{existingBranch ? null : (
				<label className="flex flex-col gap-1.5">
					<span className="text-[12px] text-muted-foreground">{t("newSession.worktree.startLabel")}</span>
					{/* 自己画下拉箭头：系统自带的贴着胶囊的圆边，和左边文字的留白对不上。 */}
					<span className="relative flex">
						<select
							value={startPoint}
							onChange={(event) => setStartPoint(event.target.value)}
							className="h-10 w-full appearance-none rounded-full bg-muted pr-10 pl-4 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-card"
						>
							{startOptions.map((option) => (
								<option key={option} value={option}>
									{option}
								</option>
							))}
						</select>
						<span
							aria-hidden
							className="icon-[solar--alt-arrow-down-linear] pointer-events-none absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 text-muted-foreground"
						/>
					</span>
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
