import { useProjectActions } from "@domains/project/hooks/useProjects";
import { Button } from "@shared/components/ui/button";
import { pathBasename } from "@shared/lib/utils";
import { projectsAtom, sessionDisplayLabel, sessionsMapAtom } from "@shared/store/atoms";
import { showToast } from "@shared/store/toast-atoms";
import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { atom, useAtom, useAtomValue } from "jotai";
import { Dialog as DialogPrimitive } from "radix-ui";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

/** 打开时发现运行目录（worktree）已被删除的会话。 */
export interface RemovedWorktreeSession {
	readonly sessionPath: string;
	/** 会话原来的运行目录，已经不在了。 */
	readonly worktreeCwd: string;
	/** 会话列在其下的项目。 */
	readonly projectCwd: string;
}

/** 与插件审批舞台同一套淡斜线；这里染成警示色，表示「不在了」。 */
const STRIPES = "repeating-linear-gradient(135deg, currentColor 0 1.5px, transparent 1.5px 9px)";

export const removedWorktreeSessionAtom = atom<RemovedWorktreeSession | null>(null);

/**
 * 会话所在的 worktree 已删除（ADR-0172）：打开它时先回到项目的新会话页，再用一个舞台说明原因。
 * 左边一张卡片写清是哪个会话、哪个 worktree，右边一键删除；也可以先留着。
 */
export function RemovedWorktreeSessionStage(): JSX.Element {
	const { t } = useTranslation("chat");
	const [removed, setRemoved] = useAtom(removedWorktreeSessionAtom);
	const sessionsMap = useAtomValue(sessionsMapAtom);
	const projects = useAtomValue(projectsAtom);
	const { deleteSession } = useProjectActions();
	const [busy, setBusy] = useState(false);

	const label = useMemo(() => {
		if (!removed) return "";
		for (const sessions of sessionsMap.values()) {
			const found = sessions.find((session) => session.path === removed.sessionPath);
			if (found) return sessionDisplayLabel(found);
		}
		return "";
	}, [removed, sessionsMap]);

	const projectName = useMemo(() => {
		if (!removed) return "";
		return projects.find((project) => project.cwd === removed.projectCwd)?.name ?? pathBasename(removed.projectCwd);
	}, [projects, removed]);
	const worktreePath = removed?.worktreeCwd ?? "";
	const cut = Math.max(worktreePath.lastIndexOf("/"), worktreePath.lastIndexOf("\\")) + 1;
	const worktreeParent = worktreePath.slice(0, cut);
	const worktreeName = worktreePath.slice(cut);

	const run = async (action: (target: RemovedWorktreeSession) => Promise<void>): Promise<void> => {
		if (!removed) return;
		setBusy(true);
		try {
			await action(removed);
			setRemoved(null);
		} catch (error) {
			showToast({
				variant: "error",
				title: t("removedWorktree.failed"),
				message: error instanceof Error ? error.message : String(error),
			});
		} finally {
			setBusy(false);
		}
	};

	return (
		<DialogPrimitive.Root open={removed !== null} onOpenChange={(open) => !open && !busy && setRemoved(null)}>
			<StageDialogContent
				closeLabel={t("removedWorktree.close")}
				onOpenAutoFocus={(event) => event.preventDefault()}
				artwork={
					<div className="w-[min(460px,calc(100vw-64px))] overflow-hidden rounded-[22px] bg-muted dark:bg-white/[0.05]">
						<div className="relative px-7 pt-7 pb-8">
							<div
								aria-hidden
								className="absolute inset-0 text-destructive opacity-[0.06] dark:opacity-[0.09]"
								style={{ backgroundImage: STRIPES }}
							/>
							<div className="relative flex items-center justify-between gap-4">
								<span className="flex size-12 items-center justify-center rounded-[14px] bg-background text-foreground">
									<span aria-hidden className="icon-[mdi--source-branch-remove] h-6 w-6" />
								</span>
								<span className="inline-flex items-center gap-1.5 text-[12px] text-destructive">
									<span aria-hidden className="icon-[solar--folder-error-linear] h-3.5 w-3.5" />
									{t("removedWorktree.tag")}
								</span>
							</div>
							<div
								className="relative mt-12 line-clamp-2 text-[26px] leading-tight font-semibold tracking-tight text-foreground"
								title={label}
							>
								{label || t("removedWorktree.untitled")}
							</div>
						</div>
						<dl className="flex flex-col gap-2.5 px-7 pt-5 pb-6 text-[13px]">
							<Row label={t("removedWorktree.project")}>
								<span className="truncate font-medium text-foreground">{projectName}</span>
							</Row>
							<Row label={t("removedWorktree.worktree")}>
								<span className="flex min-w-0 font-mono text-[12px]" title={removed?.worktreeCwd}>
									<span className="truncate text-muted-foreground">{worktreeParent}</span>
									<span className="max-w-full shrink-0 truncate font-medium text-foreground line-through decoration-destructive/60">
										{worktreeName}
									</span>
								</span>
							</Row>
						</dl>
					</div>
				}
			>
				<div className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
					{t("removedWorktree.eyebrow")}
				</div>
				<DialogPrimitive.Title className="mt-2 text-[20px] font-semibold text-foreground">
					{t("removedWorktree.title")}
				</DialogPrimitive.Title>
				<DialogPrimitive.Description className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
					{t("removedWorktree.description")}
				</DialogPrimitive.Description>

				<Button
					variant="destructive"
					className="mt-7 w-full"
					disabled={busy}
					onClick={() => void run((target) => deleteSession(target.projectCwd, target.sessionPath))}
				>
					{t("removedWorktree.delete")}
				</Button>
				<DialogPrimitive.Close asChild>
					<Button variant="ghost" size="sm" className="mt-2 w-full" disabled={busy}>
						{t("removedWorktree.keep")}
					</Button>
				</DialogPrimitive.Close>
			</StageDialogContent>
		</DialogPrimitive.Root>
	);
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }): JSX.Element {
	return (
		<div className="grid min-h-7 grid-cols-[88px_minmax(0,1fr)] items-center gap-4">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="flex min-w-0 items-center gap-2">{children}</dd>
		</div>
	);
}
