import { useAtomValue, useSetAtom } from "jotai";
import { memo, useCallback, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
	pageHeaderImmersiveAtom,
	pageHeaderLeftActionsAtom,
	pageHeaderLeftSlotAtom,
	exitStandaloneModeAtom,
	pageHeaderRightSlotAtom,
	pageHeaderTitleHiddenAtom,
} from "@shared/store/atoms";
import {
	selectStandaloneActivityTabAtom,
	standaloneActivityActiveAtom,
	standaloneModeAtom,
} from "@shared/store/standalone-activity-atoms";
import { StandaloneTabs } from "@domains/activity-panel/components/StandaloneTabs";
import { useActiveSessionRuntimeIds } from "@shared/workspace/active-session-runtime";
import { createActivityWorkspace } from "@shared/workspace/activity-workspace";
import type { WorkSurfaceScope } from "@shared/workspace/work-surface";
import { useChatViewModel } from "../hooks/useChatViewModel";
import { useWindowPinAction } from "../hooks/useWindowPinAction";
import { useBottomPanelToggle } from "@domains/bottom-panel/hooks/useBottomPanelToggle";
import { useOpenTerminal } from "@domains/bottom-panel/hooks/useOpenTerminal";
import { ChatHeaderActions } from "@vetta-org/theme-ui/chat";
import { ConversationHeaderActions } from "@domains/header-actions/ConversationHeaderActions";
import type { HeaderActionBarItem } from "@vetta-org/theme-ui/chat";
import { BackgroundTasksBadge } from "./BackgroundTasksBadge";
import { SandboxGrantsBadge } from "./SandboxGrantsBadge";
import { SessionHeaderCrumb } from "./SessionHeaderCrumb";
import { ChatHeaderNewSessionButton } from "./chat-view/ChatHeaderNewSessionButton";
import { ChatDock } from "./chat-view/ChatDock";
import { DefaultChatView, ChatComposer } from "./chat-view/DefaultChatView";
import { SessionConversation } from "../session-conversation/SessionConversation";
import { DefaultInputBarConnector } from "./input-bar/DefaultInputBarConnector";
import type { ChatViewProps } from "./chat-view/types";

const SessionFeed = memo(SessionConversation);

export const DefaultChatComposer = memo(function DefaultChatComposer({
	onSend,
	onAbort,
	onSendQueued,
	cwdOverride,
	workSurface,
}: ChatViewProps & { readonly workSurface?: WorkSurfaceScope | null }): JSX.Element {
	return (
		<ChatComposer>
			<DefaultInputBarConnector
				contentWidth="message"
				onSend={onSend}
				onAbort={onAbort}
				onSendQueued={onSendQueued}
				cwdOverride={cwdOverride}
				workSurface={workSurface}
			/>
		</ChatComposer>
	);
});

export function ChatView(props: ChatViewProps): JSX.Element {
	const { t } = useTranslation("chat");
	const { actions, model } = useChatViewModel();
	const runtimeIds = useActiveSessionRuntimeIds();
	const pin = useWindowPinAction();
	const terminal = useOpenTerminal(model.workSurface);
	const bottomPanel = useBottomPanelToggle(model.workSurface);
	const setHeaderRightSlot = useSetAtom(pageHeaderRightSlotAtom);
	const setHeaderLeftActions = useSetAtom(pageHeaderLeftActionsAtom);
	const setHeaderImmersive = useSetAtom(pageHeaderImmersiveAtom);
	const setHeaderLeftSlot = useSetAtom(pageHeaderLeftSlotAtom);
	const setHeaderTitleHidden = useSetAtom(pageHeaderTitleHiddenAtom);
	const standaloneMode = useAtomValue(standaloneModeAtom);
	const sessionCovered = useAtomValue(standaloneActivityActiveAtom) !== null;
	const selectStandaloneTab = useSetAtom(selectStandaloneActivityTabAtom);
	const exitStandaloneMode = useSetAtom(exitStandaloneModeAtom);
	// 终端、底部面板在会话标签里：停在别的标签时先切回会话，按钮才有看得见的效果。
	const openTerminal = useCallback(() => {
		selectStandaloneTab(null);
		terminal.open();
	}, [selectStandaloneTab, terminal.open]);
	const toggleBottomPanel = useCallback(() => {
		selectStandaloneTab(null);
		if (!sessionCovered || !bottomPanel.open) bottomPanel.toggle();
	}, [bottomPanel, selectStandaloneTab, sessionCovered]);
	const workspace = useMemo(
		() =>
			createActivityWorkspace(
				model.cwd ?? model.sessionId ?? "conversation:unbound",
				model.cwd,
				runtimeIds,
			),
		[model.cwd, model.sessionId, runtimeIds],
	);
	// 内置动作与插件动作同属一个按钮组（顶栏最多 7 格，可收纳、可拖动）；这里只给数据，渲染与布局在宿主按钮组里。
	const builtinHeaderActions = useMemo<HeaderActionBarItem[]>(
		() => [
			{
				key: "builtin:export",
				title: model.header.exportTitle,
				disabled: model.header.exportDisabled,
				icon: (
					<span
						className={
							model.header.exporting
								? "icon-[mdi--loading] animate-spin"
								: "icon-[solar--square-share-line-linear]"
						}
					/>
				),
				behavior: { type: "click", onClick: actions.openExport },
			},
			{
				key: "builtin:pin",
				title: pin.pinned ? t("chatView.pinButton.pinned") : t("chatView.pinButton.unpinned"),
				active: pin.pinned,
				// 窗口置顶开着时，即使被收纳也要在面板开关旁露出来，否则用户找不到取消的入口。
				promoteWhenActive: true,
				// 顶栏被挤窄、其余按钮收进「更多」时，置顶仍留在活动面板开关旁边。
				retainWhenNarrow: true,
				icon: <span className={pin.pinned ? "icon-[solar--pin-bold]" : "icon-[solar--pin-linear]"} />,
				behavior: { type: "click", onClick: pin.toggle },
			},
			{
				key: "builtin:terminal",
				title: !terminal.available
					? t("chatView.terminalButton.unavailable")
					: terminal.focused
						? t("chatView.terminalButton.focused")
						: t("chatView.terminalButton.open"),
				active: terminal.focused && !sessionCovered,
				disabled: !terminal.available,
				icon: <span className="icon-[solar--programming-linear]" />,
				behavior: { type: "click", onClick: openTerminal },
			},
			{
				key: "builtin:bottom-panel",
				title: bottomPanel.open && !sessionCovered ? t("chatView.bottomPanelButton.open") : t("chatView.bottomPanelButton.closed"),
				active: bottomPanel.open && !sessionCovered,
				icon: <span className="icon-[solar--window-frame-linear]" />,
				behavior: { type: "click", onClick: toggleBottomPanel },
			},
		],
		[actions.openExport, bottomPanel, model.header, openTerminal, pin, sessionCovered, t, terminal, toggleBottomPanel],
	);
	const headerActions = useMemo(
		() => (
			<>
				<BackgroundTasksBadge runtimeIds={runtimeIds} activityWorkspaceId={workspace.id} />
				<SandboxGrantsBadge runtimeIds={runtimeIds} />
				<ConversationHeaderActions
					builtins={builtinHeaderActions}
					cwd={model.cwd ?? null}
					pinned={
						// 独立模式没有右侧面板，它的开关换成退出独立模式。
						standaloneMode ? (
							<ChatHeaderActions.ExitStandalone
								title={t("chatView.panelButton.exitStandalone")}
								onClick={exitStandaloneMode}
							/>
						) : (
							<ChatHeaderActions.Panel
								title={model.header.panelTitle}
								open={model.header.panelOpen}
								onClick={actions.togglePanel}
							/>
						)
					}
				/>
			</>
		),
		[
			actions.togglePanel,
			builtinHeaderActions,
			exitStandaloneMode,
			model.cwd,
			model.header.panelOpen,
			model.header.panelTitle,
			runtimeIds,
			standaloneMode,
			t,
			workspace.id,
		],
	);
	const onAbort = useCallback(() => {
		void props.onAbort();
	}, [props.onAbort]);

	useEffect(() => {
		setHeaderRightSlot(headerActions);
		return () => setHeaderRightSlot(null);
	}, [headerActions, setHeaderRightSlot]);

	// 沉浸式顶栏：消息流滚到顶栏下面。渐隐在 Virtualizer 上，顶部留白在列表 Header 里（见 MessageFeedLayoutTopInset）。
	useEffect(() => {
		setHeaderImmersive(true);
		return () => setHeaderImmersive(false);
	}, [setHeaderImmersive]);

	// 标题前挂「项目 / 分支 /」：顶栏右侧已经挤满按钮，会话在哪个项目、哪个 worktree 跟标题放一起读。
	const crumbCwd = model.cwd ?? null;
	const sessionTitle = model.exportTitle;
	useEffect(() => {
		setHeaderLeftSlot(
			<>
				{standaloneMode ? null : <SessionHeaderCrumb cwd={crumbCwd} />}
				<StandaloneTabs sessionTitle={sessionTitle} sessionCrumb={<SessionHeaderCrumb cwd={crumbCwd} inTab />} />
			</>,
		);
		return () => setHeaderLeftSlot(null);
	}, [crumbCwd, sessionTitle, setHeaderLeftSlot, standaloneMode]);

	// 独立模式下，顶栏第一个标签写「项目 / 分支 / 对话」，不再单独画标题。
	useEffect(() => {
		setHeaderTitleHidden(standaloneMode);
		return () => setHeaderTitleHidden(false);
	}, [standaloneMode, setHeaderTitleHidden]);

	useEffect(() => {
		setHeaderLeftActions(<ChatHeaderNewSessionButton />);
		return () => setHeaderLeftActions(null);
	}, [setHeaderLeftActions]);

	return (
		<DefaultChatView
			workspace={workspace}
			workSurface={model.workSurface}
			standaloneScope={model.sessionId || null}
			rootClassName={model.rootClassName}
			exportState={model.exporting ? { title: model.exportTitle, onFinished: actions.finishExport } : undefined}
		>
			<ChatDock
				feed={
					<SessionFeed
						workspace={workspace}
						pendingLabel={model.pendingLabel}
						sessionId={model.sessionId}
						onSend={props.onSend}
						onAbort={onAbort}
					/>
				}
				composer={<DefaultChatComposer {...props} workSurface={model.workSurface} />}
			/>
		</DefaultChatView>
	);
}
