import { useProjectActions } from "@domains/project/hooks/useProjects";
import { Button } from "@shared/components/ui/button";
import { pathBasename } from "@shared/lib/utils";
import { projectsAtom, sessionDisplayLabel, sessionsMapAtom } from "@shared/store/atoms";
import { showToast } from "@shared/store/toast-atoms";
import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { atom, useAtom, useAtomValue } from "jotai";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { WorktreePath, WorktreeStageCard, WorktreeStageRow } from "./WorktreeStageCard";

/** 打开时发现运行目录（worktree）已被删除的会话。 */
export interface RemovedWorktreeSession {
	readonly sessionPath: string;
	/** 会话原来的运行目录，已经不在了。 */
	readonly worktreeCwd: string;
	/** 会话列在其下的项目。 */
	readonly projectCwd: string;
}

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
					<WorktreeStageCard
						tone="danger"
						icon="icon-[mdi--source-branch-remove]"
						tag={t("removedWorktree.tag")}
						tagIcon="icon-[solar--folder-error-linear]"
						title={label || t("removedWorktree.untitled")}
					>
						<WorktreeStageRow label={t("removedWorktree.project")}>
							<span className="truncate font-medium text-foreground">{projectName}</span>
						</WorktreeStageRow>
						<WorktreeStageRow label={t("removedWorktree.worktree")}>
							<WorktreePath path={removed?.worktreeCwd ?? ""} struck />
						</WorktreeStageRow>
					</WorktreeStageCard>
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
