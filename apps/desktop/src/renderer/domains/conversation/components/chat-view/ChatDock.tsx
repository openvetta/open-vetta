import { toolPhaseText } from "@shared/conversation/tool-phase";
import { cn } from "@shared/lib/utils";
import { chatMessagesAtom, isConversationBusyAtom } from "@shared/store/atoms";
import { type ChatDockMode, chatDockModeAtom } from "@shared/store/chat-dock-atoms";
import { FLOATING_PANEL_CLASS, FLOATING_PANEL_VARIANT_CLASS, FloatingPanelButton } from "@vetta-org/ui/floating-panel";
import { useAtom, useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toolLabel } from "../blocks/tool-views/shared/parse-tool";
import type { GroupBlock } from "../message-list/progressGroupModel";
import { compactWorkActivityText, selectWorkGroupActivity } from "../message-list/workActivityModel";

/** 扁平而不是玻璃：它压在任意内容（画布、网页）上，底要够实，文字才读得清。 */
const DOCK_SURFACE_CLASS = cn(FLOATING_PANEL_CLASS, FLOATING_PANEL_VARIANT_CLASS.flat, "pointer-events-auto");

/** agent 此刻在做什么，措辞与消息流里进行中的那一行一致；空闲时为 null。 */
function useDockActivity(): string | null {
	const { t } = useTranslation("chat");
	const busy = useAtomValue(isConversationBusyAtom);
	const tail = useAtomValue(chatMessagesAtom).at(-1);
	if (!busy) return null;
	const blocks = tail?.kind === "agent" ? tail.blocks : [];
	if (blocks.at(-1)?.type === "text") return t("chatDock.replying");
	const activity = selectWorkGroupActivity(
		blocks.filter((block): block is GroupBlock => block.type === "thinking" || block.type === "tool_call"),
	);
	if (activity?.type !== "tool") return t("messageList.progressGroup.thinking");
	const { args, currentPhase } = activity.block;
	return (
		compactWorkActivityText(toolPhaseText(currentPhase ?? "", t)) ||
		compactWorkActivityText(typeof args.description === "string" ? args.description : "") ||
		toolLabel(activity.block, true).name
	);
}

function ChatDockBar({ mode, onModeChange }: { readonly mode: ChatDockMode; readonly onModeChange: (mode: ChatDockMode) => void }) {
	const { t } = useTranslation("chat");
	const activity = useDockActivity();
	const label = (
		<span className={cn("min-w-0 truncate", activity && "processing-shimmer")}>{activity ?? t("chatDock.title")}</span>
	);
	if (mode === "minimized") {
		return (
			<div className={cn(DOCK_SURFACE_CLASS, "mx-auto mt-auto mb-3 flex max-w-80 rounded-full p-0.5")}>
				<FloatingPanelButton
					className="min-w-0 rounded-full px-2.5"
					title={t("chatDock.restore")}
					onClick={() => onModeChange("composer")}
				>
					<span aria-hidden className="icon-[solar--chat-round-line-linear] size-3.5 shrink-0" />
					{label}
				</FloatingPanelButton>
			</div>
		);
	}
	const expanded = mode === "expanded";
	return (
		<div className={cn(DOCK_SURFACE_CLASS, "mx-auto mt-2 mb-1 flex max-w-[min(28rem,calc(100%-2rem))] shrink-0 rounded-full p-0.5")}>
			<FloatingPanelButton
				className="min-w-0 rounded-full px-2.5"
				aria-expanded={expanded}
				title={expanded ? t("chatDock.collapse") : t("chatDock.expand")}
				onClick={() => onModeChange(expanded ? "composer" : "expanded")}
			>
				{label}
				<span
					aria-hidden
					className={cn(
						"size-3.5 shrink-0 text-muted-foreground",
						expanded ? "icon-[solar--alt-arrow-down-linear]" : "icon-[solar--alt-arrow-up-linear]",
					)}
				/>
			</FloatingPanelButton>
			<FloatingPanelButton
				className="shrink-0 rounded-full px-2 text-muted-foreground"
				aria-label={t("chatDock.minimize")}
				title={t("chatDock.minimize")}
				onClick={() => onModeChange("minimized")}
			>
				<span aria-hidden className="icon-[solar--minus-circle-linear] size-3.5" />
			</FloatingPanelButton>
		</div>
	);
}

/**
 * 会话列里的消息流与输入框。会话在前台时照常铺满；独立模式切到要了对话的标签时，同一份输入框浮在标签内容底部，
 * 消息流按需展开成卡片。两者始终挂在原处、只换样式，草稿、附件、滚动位置和流式输出都不中断。
 */
export function ChatDock({ feed, composer }: { readonly feed: ReactNode; readonly composer: ReactNode }): JSX.Element {
	const [mode, setMode] = useAtom(chatDockModeAtom);
	const expanded = mode === "expanded";
	const feedHidden = mode !== null && !expanded;
	return (
		<>
			<div
				data-chat-dock-feed=""
				data-message-feed-embedded={expanded || undefined}
				inert={feedHidden}
				className={cn(
					"flex min-h-0 flex-col",
					expanded
						? cn(DOCK_SURFACE_CLASS, "mx-auto mt-auto h-3/5 w-[calc(100%-2rem)] max-w-160 overflow-clip")
						: "flex-1",
					// 藏起时照样占满剩下的高度：列表不用重新排版，输入框也自然贴在底部。
					feedHidden && "invisible",
				)}
			>
				{feed}
			</div>
			{mode !== null ? <ChatDockBar mode={mode} onModeChange={setMode} /> : null}
			<div
				data-chat-dock-composer=""
				className={cn(
					"shrink-0",
					mode !== null && "pointer-events-auto mx-auto w-full max-w-2xl",
					mode === "minimized" && "hidden",
				)}
			>
				{composer}
			</div>
		</>
	);
}
