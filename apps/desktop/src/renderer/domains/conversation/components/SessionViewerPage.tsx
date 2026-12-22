import { useReadableBoardPosts } from "@domains/swarm/swarm-board-post-display";
import { ActivityPanel } from "@domains/activity-panel/components/ActivityPanel";
import { Button } from "@shared/components/ui/button";
import { cn } from "@shared/lib/utils";
import {
	activeSessionAtom,
	pageHeaderLeftSlotAtom,
	pageHeaderRightSlotAtom,
	pageHeaderTitleAtom,
} from "@shared/store/atoms";
import { useActiveSessionRuntimeIds } from "@shared/workspace/active-session-runtime";
import { createActivityWorkspace } from "@shared/workspace/activity-workspace";
import { useThemeSurface } from "@vetta-org/theme-sdk/appearance";
import { SessionViewerPageView } from "@vetta-org/theme-ui/chat";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useSessionViewerPageModel } from "../hooks/useSessionViewerPageModel";
import { ChatExportHost } from "./ChatExportHost";
import { TranscriptConversation } from "./TranscriptConversation";

/** Read-only viewer for external and child sessions. */
export function SessionViewerPage(): JSX.Element {
	const { t } = useTranslation("chat");
	const navigate = useNavigate();
	const search = useSearch({ strict: false });
	const isSubagent = search.origin === "subagent";
	const childTitle = isSubagent ? search.title : undefined;
	const parentCwd = useAtomValue(activeSessionAtom)?.cwd ?? null;
	const activeRuntimeIds = useActiveSessionRuntimeIds();
	const surface = useThemeSurface("chat.sessionViewerPage");
	const model = useSessionViewerPageModel();
	const messages = useReadableBoardPosts(model.messages);
	const setHeaderRight = useSetAtom(pageHeaderRightSlotAtom);
	const setHeaderLeft = useSetAtom(pageHeaderLeftSlotAtom);
	const setHeaderTitle = useSetAtom(pageHeaderTitleAtom);
	const workspace = useMemo(() => {
		// A child session keeps the parent's activity panel, on the tab it was left on.
		const cwd = (isSubagent && parentCwd) || model.kbCwd || model.imCwd || null;
		return createActivityWorkspace(
			cwd ?? model.path ?? (model.isKnowledge ? "knowledge:unbound" : "viewer:unbound"),
			cwd,
			activeRuntimeIds,
		);
	}, [activeRuntimeIds, isSubagent, model.imCwd, model.isKnowledge, model.kbCwd, model.path, parentCwd]);
	const header = useMemo(
		() => (
			<div className="flex items-center gap-2 text-[12px] text-muted-foreground">
				<span className="hidden truncate sm:inline">{t(isSubagent ? "subagentCard.viewerSubtitle" : "sessionViewer.header.subtitle")}</span>
				<span
					className={
						model.isIm
							? "rounded bg-primary/15 px-1.5 py-[1px] text-[10px] font-semibold uppercase tracking-wide text-primary"
							: "rounded bg-muted/60 px-1.5 py-[1px] text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
					}
				>
					{model.isIm ? t("sessionViewer.badge.liveUpdate") : t("sessionViewer.badge.readOnly")}
				</span>
				<Button
					size="icon-xs"
					variant="ghost"
					title={t("sessionViewer.exportButton.title")}
					disabled={model.messages.length === 0 || model.exporting}
					onClick={model.onStartExport}
				>
					<span
						className={
							model.exporting
								? "icon-[mdi--loading] animate-spin text-[14px]"
								: "icon-[mdi--language-html5] text-[14px]"
						}
					/>
				</Button>
				<Button
					size="icon-xs"
					variant="ghost"
					title={
						model.panelOpen
							? t("sessionViewer.panelToggleButton.titleClose")
							: t("sessionViewer.panelToggleButton.titleOpen")
					}
					onClick={model.onTogglePanel}
					className={model.panelOpen ? "bg-accent text-foreground" : ""}
				>
					<span className="icon-[solar--sidebar-minimalistic-linear] -scale-x-100 text-[14px]" />
				</Button>
			</div>
		),
		[
			isSubagent,
			model.exporting,
			model.isIm,
			model.messages.length,
			model.onStartExport,
			model.onTogglePanel,
			model.panelOpen,
			t,
		],
	);

	useEffect(() => {
		setHeaderRight(header);
		return () => setHeaderRight(null);
	}, [header, setHeaderRight]);

	useEffect(() => {
		if (!isSubagent) return;
		const back = t("subagentCard.back");
		setHeaderLeft(
			<ButtonGroup blur={false} className="no-drag">
				<ButtonGroupItem
					aria-label={back}
					title={back}
					icon={<span aria-hidden="true" className="icon-[solar--alt-arrow-left-linear] size-4" />}
					onClick={() => void navigate({ to: "/" })}
				/>
			</ButtonGroup>,
		);
		return () => setHeaderLeft(null);
	}, [isSubagent, navigate, setHeaderLeft, t]);

	useEffect(() => {
		if (!childTitle) return;
		setHeaderTitle(childTitle);
		return () => setHeaderTitle(null);
	}, [childTitle, setHeaderTitle]);

	return (
		<SessionViewerPageView
			rootClassName={cn("flex h-full min-w-0 flex-1 flex-col bg-background", surface?.rootClassName)}
			emptyPathLabel={model.emptyPathLabel}
			error={model.error}
			errorPrefix={model.errorPrefix}
			hasPath={Boolean(model.path)}
			exportHost={
				model.exporting ? (
					<ChatExportHost
						messages={messages}
						title={model.exportTitle}
						onFinished={model.onExportFinished}
					/>
				) : null
			}
			messageList={
				<TranscriptConversation feedKey={model.path || null} messages={messages} workspace={workspace} />
			}
			activityPanel={
				model.isKnowledge ? (
					<ActivityPanel
						workspace={workspace}
						enablePluginTabs={false}
						knowledgeHistory
					/>
				) : (
					<ActivityPanel workspace={workspace} enablePluginTabs={false} />
				)
			}
		/>
	);
}
