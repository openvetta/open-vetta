import { RendererMarkdownContent } from "@shared/components/RendererMarkdownContent";
import { useNavigate } from "@tanstack/react-router";
import { activeSessionAtom } from "@shared/store/atoms";
import { isSwarmLive, useSwarmSession } from "@shared/store/swarm-atoms";
import { SwarmWorkerReplyCardView, type SwarmWorkerReplyCardLabels } from "@vetta-org/theme-ui/swarm";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { createSwarmReplyCardLabels } from "../swarm-labels";
import { swarmDirectExchanges } from "../swarm-timeline";

/**
 * The user's direct messages to workers and their answers, in the coordinator's conversation. They do
 * not wake the coordinator and are not messages of its own, so they sit below the conversation while
 * the swarm runs.
 */
export function SwarmReplyCards(): JSX.Element | null {
	const { t } = useTranslation("swarm");
	const session = useAtomValue(activeSessionAtom);
	const state = useSwarmSession(session?.runtimeId);
	const navigate = useNavigate();
	const exchanges = useMemo(() => swarmDirectExchanges(state.posts), [state.posts]);
	const replied = useMemo(() => createSwarmReplyCardLabels(t), [t]);
	const pending = useMemo<SwarmWorkerReplyCardLabels>(
		() => ({ ...replied, title: (name) => t("reply.pendingTitle", { name }) }),
		[replied, t],
	);
	// They are for the swarm that is running: once it has ended there is nobody left to answer.
	const members = isSwarmLive(state.view) ? state.view.members : undefined;
	if (!members || exchanges.length === 0) return null;
	const openWorker = (name: string) => {
		const file = members.find((member) => member.name === name)?.sessionFile;
		if (file) void navigate({ to: "/viewer/$path", params: { path: encodeURIComponent(file) }, search: { origin: "subagent" } });
	};
	return (
		<div className="flex flex-col gap-4 py-2" data-swarm-replies>
			{exchanges.map((exchange) => {
				const member = members.find((candidate) => candidate.name === exchange.worker);
				return (
					<SwarmWorkerReplyCardView
						key={exchange.key}
						worker={{ id: exchange.worker, name: exchange.worker, dispatchIndex: member?.colorIndex ?? 0 }}
						instruction={exchange.instruction || undefined}
						labels={exchange.reply ? replied : pending}
						onOpenWorker={openWorker}
					>
						{exchange.reply ? (
							<RendererMarkdownContent text={exchange.reply} cwd={session?.cwd ?? null} />
						) : (
							<span className="text-[13px] text-muted-foreground">{t("reply.pending")}</span>
						)}
					</SwarmWorkerReplyCardView>
				);
			})}
		</div>
	);
}
