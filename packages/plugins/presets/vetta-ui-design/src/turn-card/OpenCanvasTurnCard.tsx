import { useActiveConversation, useConversationMessages, useTranslation } from "@vetta-org/plugin-sdk";
import { useMemo, useSyncExternalStore } from "react";
import { getVisibleCanvasCwd, onCanvasVisibility } from "../canvas/design-runtime";
import { designName, openCanvasFor } from "../header/canvas-header-action";
import { getPluginCtx } from "../plugin-context";
import { cachedDesignPaths, subscribeDesignPaths } from "../vetd/design-presence";
import { sessionDesignOf } from "../vetd/design-target";
import { sessionDidDesignWork } from "../vetd/design-work";

/**
 * 消息列表底部的「打开画布」入口（turn 卡）。
 *
 * 画布不再在切入会话时自动展开，只在用户正在看的会话新建设计时打开一次；其余时候
 * 由这张卡给入口。只在这个会话做过设计、且画布此刻不在用户眼前时出现——在有设计稿的
 * 仓库里写代码不该每轮都挂一张卡（那种情况顶栏的「打开画布」仍然在）。
 */
export function OpenCanvasTurnCard(): JSX.Element | null {
	const { t } = useTranslation();
	const { id, cwd } = useActiveConversation();
	const messages = useConversationMessages();
	const didDesign = useMemo(() => sessionDidDesignWork(messages), [messages]);
	const visibleCanvasCwd = useSyncExternalStore(onCanvasVisibility, getVisibleCanvasCwd);
	const designs = useSyncExternalStore(subscribeDesignPaths, () => (cwd ? cachedDesignPaths(cwd) : undefined));

	if (!cwd || !didDesign || visibleCanvasCwd === cwd) return null;
	// 设计稿已经被删光了：没有画布可开。
	if (designs && designs.length === 0) return null;
	// 打开这个会话在做的那份；老会话没有记录时，项目里只有一份就开它，否则交给画布自己记住的选择。
	const own = id ? sessionDesignOf(id) : null;
	const target = own && (!designs || designs.includes(own)) ? own : designs?.length === 1 ? designs[0] : undefined;
	const iconUrl = getPluginCtx().plugin.iconUrl;
	const open = (): void => openCanvasFor(cwd, target);

	return (
		<div className="flex items-center gap-3 rounded-lg border border-border/60 bg-card/60 px-3 py-2.5 text-[12px]">
			<div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent/50">
				{iconUrl ? (
					<img src={iconUrl} alt="" className="h-4.5 w-4.5 object-contain" draggable={false} />
				) : (
					<span aria-hidden className="icon-[solar--palette-2-linear] h-4 w-4 text-muted-foreground" />
				)}
			</div>
			<div className="min-w-0 flex-1">
				<div className="truncate font-medium text-foreground">
					{target ? t("turnCard.openCanvas.titleNamed", { name: designName(target) }) : t("turnCard.openCanvas.title")}
				</div>
				<div className="truncate text-muted-foreground">{t("turnCard.openCanvas.hint")}</div>
			</div>
			<button
				type="button"
				onClick={open}
				className="shrink-0 rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				{t("header.openCanvas")}
			</button>
		</div>
	);
}
