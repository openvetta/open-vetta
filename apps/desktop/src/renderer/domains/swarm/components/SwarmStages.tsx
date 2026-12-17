import { activeSessionAtom } from "@shared/store/atoms";
import { useSwarmSession } from "@shared/store/swarm-atoms";
import { SwarmEndStageView, SwarmRestartStageView, SwarmSpendLimitStageView } from "@vetta-org/theme-ui/swarm";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { swarmEndRequestAtom, useSwarmActions } from "../swarm-actions";
import { useOpenSwarmPanel } from "../swarm-hooks";
import {
	createSwarmEndStageLabels,
	createSwarmRestartStageLabels,
	createSwarmSpendLimitStageLabels,
} from "../swarm-labels";
import { type SwarmMappingContext, swarmUnfinishedWorkers, swarmUnlandedWorkers } from "../swarm-view-model-mapping";

/** Stages list workers by name; no waiting times are shown, so the clock does not matter here. */
const STAGE_CONTEXT: SwarmMappingContext = { now: 0, browserProfile: (profileId) => profileId };

type SwarmStage = "end" | "restart" | "spend" | null;

/** A phase the user has dismissed stays dismissed until the swarm enters another one. */
const phaseKey = (view: CodingAgentSwarmView) =>
	`${view.swarmId}:${view.phase.kind}:${"reason" in view.phase ? view.phase.reason : ""}:${"at" in view.phase ? view.phase.at : ""}`;

function stageFor(view: CodingAgentSwarmView | null, endRequested: boolean, dismissed: string | null): SwarmStage {
	if (!view) return null;
	if (endRequested) return "end";
	if (dismissed === phaseKey(view)) return null;
	const phase = view.phase;
	if (phase.kind === "ending") return "end";
	if (phase.kind === "paused" && phase.reason === "app-restart") return "restart";
	if (phase.kind === "paused" && phase.reason === "cost-limit") return "spend";
	return null;
}

/** The user's spending limit, read when the spend stage opens; the view reports only what was spent. */
function useCostPauseLimit(active: boolean): number | null {
	const [limit, setLimit] = useState<number | null>(null);
	useEffect(() => {
		if (!active) return;
		let cancelled = false;
		void window.vetta.config.get().then(
			(config) => {
				if (!cancelled) setLimit(config.swarm?.costPauseLimit ?? null);
			},
			() => undefined,
		);
		return () => {
			cancelled = true;
		};
	}, [active]);
	return limit;
}

/**
 * Decisions a swarm needs from the user, as stages rather than notifications: what to do with unlanded
 * changes when it ends, whether to continue after an app restart, and the spending limit it hit.
 */
export function SwarmStages(): JSX.Element | null {
	const { t } = useTranslation("swarm");
	const session = useAtomValue(activeSessionAtom);
	const sessionId = session?.runtimeId ?? null;
	const view = useSwarmSession(sessionId).view;
	const [endRequest, setEndRequest] = useAtom(swarmEndRequestAtom);
	const [dismissed, setDismissed] = useState<string | null>(null);
	const actions = useSwarmActions(sessionId);
	const openPanel = useOpenSwarmPanel(session?.cwd);
	const labels = useMemo(
		() => ({
			end: createSwarmEndStageLabels(t),
			restart: createSwarmRestartStageLabels(t),
			spend: createSwarmSpendLimitStageLabels(t),
		}),
		[t],
	);
	const stage = stageFor(view, endRequest !== null && endRequest.sessionId === sessionId, dismissed);
	const limit = useCostPauseLimit(stage === "spend");
	if (!view) return null;

	const dismiss = () => {
		setEndRequest(null);
		setDismissed(phaseKey(view));
	};
	const busy = actions.busy;
	return (
		<>
			<SwarmEndStageView
				open={stage === "end"}
				workers={swarmUnlandedWorkers(view, STAGE_CONTEXT)}
				labels={labels.end}
				busy={busy}
				onLandAll={() => void actions.endWith({ kind: "land-all" })}
				onDiscardAll={() => void actions.endWith({ kind: "discard-all" })}
				onReviewEach={() => {
					dismiss();
					openPanel();
				}}
				onClose={dismiss}
			/>
			<SwarmRestartStageView
				open={stage === "restart"}
				unfinished={swarmUnfinishedWorkers(view, STAGE_CONTEXT)}
				labels={labels.restart}
				busy={busy}
				onContinue={() => void actions.resumeAfterRestart("continue")}
				onEnd={() => void actions.resumeAfterRestart("end")}
				onClose={dismiss}
			/>
			<SwarmSpendLimitStageView
				open={stage === "spend"}
				spentUsd={view.costTotal}
				limitUsd={limit ?? view.costTotal}
				workers={view.members
					.filter((member) => member.state.kind !== "retired")
					.map((member) => ({ id: member.name, name: member.name, dispatchIndex: member.colorIndex }))}
				labels={labels.spend}
				busy={busy}
				onAcknowledge={dismiss}
				onEnd={() => {
					setDismissed(phaseKey(view));
					void actions.end();
				}}
			/>
		</>
	);
}
