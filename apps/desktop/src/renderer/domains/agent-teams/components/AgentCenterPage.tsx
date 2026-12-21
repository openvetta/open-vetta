import { confirmDialogAtom, pageHeaderTitleHiddenAtom } from "@shared/store/atoms";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useSetAtom } from "jotai";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAgentCenterModel } from "../hooks/useAgentCenterModel";
import { AgentCenterView } from "./AgentCenterView";
import { AgentProfileSheet } from "./AgentProfileSheet";

/**
 * 侧栏「智能体」入口页：智能体库的统一管理入口。
 * 档案抽屉由 `?agent=` 驱动，Esc 与返回键就是关闭。
 */
export function AgentCenterPage(): JSX.Element {
	const { t } = useTranslation("agent-teams");
	const confirm = useSetAtom(confirmDialogAtom);
	const setHeaderTitleHidden = useSetAtom(pageHeaderTitleHiddenAtom);
	const navigate = useNavigate();
	const { agent: agentParam } = useSearch({ strict: false }) as { agent?: string };
	const model = useAgentCenterModel({ defaultName: t("library.defaultAgentName") });

	useEffect(() => {
		setHeaderTitleHidden(true);
		return () => setHeaderTitleHidden(false);
	}, [setHeaderTitleHidden]);

	const openAgent = useCallback(
		(agentId: string) => void navigate({ to: "/agents", search: { agent: agentId }, replace: true }),
		[navigate],
	);
	const closeSheet = useCallback(() => void navigate({ to: "/agents", search: {}, replace: true }), [navigate]);

	// 关闭动画期间保留抽屉内容，Vaul 报告退出动画结束后才卸载。
	const [agentMounted, setAgentMounted] = useState(agentParam !== undefined);
	useEffect(() => {
		if (agentParam !== undefined) setAgentMounted(true);
	}, [agentParam]);

	const sheetAgent = agentParam && agentParam !== "new" ? model.findAgent(agentParam) : undefined;

	function requestDeleteAgent(): void {
		if (!sheetAgent) return;
		confirm({
			title: t("library.deleteTitle"),
			message: t("library.deleteMessage", { name: sheetAgent.name }),
			confirmLabel: t("library.delete"),
			variant: "danger",
			onConfirm: () => {
				void model.actions.deleteAgent(sheetAgent).then((deleted) => {
					if (deleted) closeSheet();
				});
			},
		});
	}

	if (model.loading) {
		return <div className="p-8 text-[13px] text-muted-foreground">{t("loading")}</div>;
	}

	if (model.error && !model.loaded) {
		return <div className="p-8 text-[13px] text-destructive">{t("error.load", { error: model.error })}</div>;
	}

	return (
		<>
			<AgentCenterView
				model={model}
				onOpenAgent={openAgent}
				onCreateAgent={() => void navigate({ to: "/agents", search: { agent: "new" }, replace: true })}
			/>

			{(agentMounted || agentParam !== undefined) && (
				<AgentProfileSheet
					open={agentParam !== undefined}
					mode={agentParam === "new" ? "create" : "edit"}
					agent={sheetAgent}
					blueprints={model.blueprints}
					plugins={model.plugins}
					capabilities={model.capabilities}
					onClose={closeSheet}
					onExited={() => {
						if (agentParam === undefined) setAgentMounted(false);
					}}
					onSave={model.actions.saveAgent}
					onCreate={model.actions.createAgent}
					// 提供方维护的档案不给删除入口：它由提供方装卸，删了下次启动也会回来。
					{...(sheetAgent?.source ? {} : { onDelete: requestDeleteAgent })}
				/>
			)}
		</>
	);
}
