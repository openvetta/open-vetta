import { TranscriptConversation } from "@domains/conversation/components/TranscriptConversation";
import { useSessionHistoryViewer } from "@domains/conversation/hooks/useSessionHistoryViewer";
import { useModelOptions } from "@shared/components/ModelSelect/useModelOptions";
import { activeSessionAtom } from "@shared/store/atoms";
import { useSwarmSession } from "@shared/store/swarm-atoms";
import { createActivityWorkspace } from "@shared/workspace/activity-workspace";
import { useNavigate } from "@tanstack/react-router";
import { SwarmWorkerStageView } from "@vetta-org/theme-ui/swarm";
import { useAtom, useAtomValue } from "jotai";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { displayBoardPosts } from "../swarm-board-post-display";
import { useSwarmViewModel } from "../swarm-hooks";
import { createSwarmWorkerStageLabels, useSwarmLabels } from "../swarm-labels";
import { swarmWorkerBrief } from "../swarm-timeline";
import { swarmWorkerStageAtom } from "../swarm-worker-target";

/**
 * A worker's work as a stage, without leaving the conversation: its record (read-only, following the
 * session file while the worker writes) beside its state, brief, todo, model, copy, unlanded files and spend.
 * A retired worker or an ended swarm opens the same way. The session page stays one click away.
 */
export function SwarmWorkerStage(): JSX.Element {
	const { t } = useTranslation("swarm");
	const [target, setTarget] = useAtom(swarmWorkerStageAtom);
	const navigate = useNavigate();
	const live = useSwarmSession(target?.sessionId ?? null);
	const state = target?.snapshot ?? live;
	const model = useSwarmViewModel(state);
	const labels = useSwarmLabels();
	const stageLabels = useMemo(() => createSwarmWorkerStageLabels(t), [t]);
	const cwd = useAtomValue(activeSessionAtom)?.cwd ?? null;

	const name = target?.worker ?? null;
	const member = name ? state.view?.members.find((candidate) => candidate.name === name) : undefined;
	const worker = model?.workers.find((candidate) => candidate.id === name) ?? null;
	const sessionFile = member?.sessionFile ?? null;
	const { messages: record } = useSessionHistoryViewer(target && sessionFile ? sessionFile : undefined);
	// The worker's input is board posts in the model's envelope; show each as a header and its text.
	const messages = useMemo(
		() =>
			record.map((item) =>
				item.kind === "user" && item.text.includes("<board_post")
					? {
							...item,
							text: displayBoardPosts(item.text, {
								queen: t("coordinator.name"),
								intent: (intent) => t(`intent.${intent}`, { defaultValue: intent }),
							}),
						}
					: item,
			),
		[record, t],
	);
	const workspace = useMemo(
		() => createActivityWorkspace(`swarm-worker:${target?.sessionId ?? ""}:${name ?? ""}`, cwd, target ? [target.sessionId] : []),
		[cwd, name, target],
	);
	const brief = useMemo(() => (name ? swarmWorkerBrief(state.posts, name) : null), [name, state.posts]);
	// The record keeps "provider/id"; show the name the model picker shows, or the key once it is gone.
	const { options: modelOptions } = useModelOptions();
	const modelKey = member?.model ?? null;
	const modelName = modelKey ? (modelOptions.find((option) => option.key === modelKey)?.displayName ?? modelKey) : null;

	const openSession = () => {
		if (!sessionFile) return;
		setTarget(null);
		void navigate({ to: "/viewer/$path", params: { path: encodeURIComponent(sessionFile) }, search: { origin: "subagent" } });
	};

	return (
		<SwarmWorkerStageView
			open={target !== null && worker !== null}
			worker={worker}
			brief={brief}
			model={modelName}
			copy={member?.workingCopy ? (member.workingCopy.kind === "copy" ? member.workingCopy.copyKind : "claims") : null}
			paused={state.view?.phase.kind === "paused"}
			transcript={
				<div className="relative flex min-h-0 flex-1 flex-col">
					<TranscriptConversation
						feedKey={sessionFile}
						messages={messages}
						workspace={workspace}
						isStreaming={member?.state.kind === "working"}
					/>
				</div>
			}
			labels={labels}
			stageLabels={stageLabels}
			onOpenSession={sessionFile ? openSession : undefined}
			onClose={() => setTarget(null)}
		/>
	);
}
