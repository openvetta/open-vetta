import type {
	SwarmEndStageLabels,
	SwarmLabels,
	SwarmRestartStageLabels,
	SwarmSpendLimitStageLabels,
	SwarmWorkerReplyCardLabels,
	SwarmWorkerStageLabels,
} from "@vetta-org/theme-ui/swarm";
import type { TFunction } from "i18next";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

type SwarmT = TFunction<"swarm">;

const LANDED_KEY = {
	none: "system.landed",
	verified: "system.landedVerified",
	outdated: "system.landedOutdated",
} as const;

/** Every string the swarm views show, from the `swarm` namespace. */
export function createSwarmLabels(t: SwarmT): SwarmLabels {
	return {
		state: {
			working: t("state.working"),
			waiting: t("state.waiting"),
			idle: t("state.idle"),
			queued: t("state.queued"),
			blocked: t("state.blocked"),
			retired: t("state.retired"),
			paused: t("state.paused"),
		},
		coordinator: t("coordinator.name"),
		coordinatorState: { thinking: t("coordinator.thinking"), standby: t("coordinator.standby") },
		workerKind: {
			general: t("workerKind.general"),
			readonly: t("workerKind.readonly"),
			verifier: t("workerKind.verifier"),
		},
		viewOverview: t("view.overview"),
		viewBoard: t("view.board"),
		viewHive: t("view.hive"),
		viewLandings: t("view.landings"),
		summary: (workers, busy, cost) => t("summary.active", { workers, busy, cost }),
		summaryPaused: (workers) => t("summary.paused", { workers }),
		summaryEnded: (workers, cost) => t("summary.ended", { workers, cost }),
		overview: {
			all: t("overview.all"),
			team: t("overview.team"),
			goal: t("overview.goal"),
			noGoal: t("overview.noGoal"),
			tasks: t("overview.tasks"),
			noTasks: t("overview.noTasks"),
			steps: t("overview.steps"),
			done: (done, total) => t("overview.done", { done, total }),
			taskStatus: {
				pending: t("overview.taskStatus.pending"),
				in_progress: t("overview.taskStatus.in_progress"),
				done: t("overview.taskStatus.done"),
				cancelled: t("overview.taskStatus.cancelled"),
			},
			openRecord: t("overview.openRecord"),
		},
		retiredGroup: (count) => t("retiredGroup", { count }),
		intent: { question: t("intent.question"), reply: t("intent.reply"), inform: t("intent.inform") },
		waitingDetail: (what, minutes) => t("waitingDetail", { what, minutes }),
		retry: (attempt, max) => t("retry", { attempt, max }),
		blockedConflict: (count) => t("blocked.conflict", { count }),
		blockedRequestFailed: t("blocked.requestFailed"),
		todo: (done, total) => t("todo", { done, total }),
		unlanded: (count) => t("unlanded", { count }),
		system: (event) => {
			switch (event.kind) {
				case "landed":
					return t(LANDED_KEY[event.verdict], { worker: event.worker, count: event.files });
				case "discarded":
					return t("system.discarded", { worker: event.worker });
				case "retired":
					return t("system.retired", { worker: event.worker });
				case "conflict":
					return t("system.conflict", { worker: event.worker, count: event.files });
				case "directive":
					return t("system.directive", { worker: event.worker, excerpt: event.excerpt });
			}
		},
		newPosts: (count) => t("board.newPosts", { count }),
		showMore: t("board.showMore"),
		showLess: t("board.showLess"),
		emptyBoard: t("board.empty"),
		awaitingReply: (name) => t("board.awaitingReply", { name }),
		openRecordHint: t("hive.openRecordHint"),
		endSwarm: t("endSwarm"),
		beeName: (name, state, detail) =>
			detail ? t("a11y.beeDetail", { name, state, detail }) : t("a11y.bee", { name, state }),
		cardBusy: (count) => t("card.busy", { count }),
		cardBlocked: (count) => t("card.blocked", { count }),
		cardUnlanded: (count) => t("card.unlanded", { count }),
		cardTitle: t("tab"),
		cardMore: (count) => t("card.more", { count }),
		cardMoreTasks: (count) => t("card.moreTasks", { count }),
		excludesExternalCost: t("card.excludesExternal"),
		openPanel: t("card.open"),
	};
}

export function createSwarmReplyCardLabels(t: SwarmT): SwarmWorkerReplyCardLabels {
	return {
		title: (name) => t("reply.title", { name }),
		instruction: t("reply.instruction"),
		openRecord: t("reply.openRecord"),
	};
}

export function createSwarmWorkerStageLabels(t: SwarmT): SwarmWorkerStageLabels {
	return {
		eyebrow: t("workerStage.eyebrow"),
		brief: t("workerStage.brief"),
		noBrief: t("workerStage.noBrief"),
		model: t("workerStage.model"),
		workingCopy: t("workerStage.workingCopy"),
		copy: {
			"git-worktree": t("workerStage.copy.git-worktree"),
			clone: t("workerStage.copy.clone"),
			claims: t("workerStage.copy.claims"),
		},
		noCopy: t("workerStage.noCopy"),
		changes: t("workerStage.changes"),
		noChanges: t("workerStage.noChanges"),
		cost: t("workerStage.cost"),
		openSession: t("workerStage.openSession"),
		close: t("workerStage.close"),
	};
}

export function createSwarmEndStageLabels(t: SwarmT): SwarmEndStageLabels {
	return {
		eyebrow: t("stage.end.eyebrow"),
		tag: t("stage.end.tag"),
		title: (count) => t("stage.end.title", { count }),
		description: t("stage.end.description"),
		files: (count) => t("stage.end.changes", { count }),
		landAll: t("stage.end.landAll"),
		reviewEach: t("stage.end.reviewEach"),
		discardAll: t("stage.end.discardAll"),
		keepRunning: t("stage.end.keepRunning"),
		close: t("stage.end.close"),
	};
}

export function createSwarmRestartStageLabels(t: SwarmT): SwarmRestartStageLabels {
	return {
		eyebrow: t("stage.restart.eyebrow"),
		tag: t("stage.restart.tag"),
		title: t("stage.restart.title"),
		unfinished: (count) => t("stage.restart.unfinished", { count }),
		description: t("stage.restart.description"),
		continue: t("stage.restart.continue"),
		end: t("stage.restart.end"),
		later: t("stage.restart.later"),
		close: t("stage.restart.close"),
	};
}

export function createSwarmSpendLimitStageLabels(t: SwarmT): SwarmSpendLimitStageLabels {
	return {
		eyebrow: t("stage.spend.eyebrow"),
		tag: t("stage.spend.tag"),
		title: t("stage.spend.title"),
		description: t("stage.spend.description"),
		spent: t("stage.spend.spent"),
		limit: t("stage.spend.limit"),
		acknowledge: t("stage.spend.acknowledge"),
		end: t("stage.spend.end"),
		close: t("stage.spend.close"),
	};
}

/** Swarm labels in the current language, rebuilt when it changes. */
export function useSwarmLabels(): SwarmLabels {
	const { t, i18n } = useTranslation("swarm");
	// biome-ignore lint/correctness/useExhaustiveDependencies: `t` is stable; the language decides the strings.
	return useMemo(() => createSwarmLabels(t), [t, i18n.language]);
}
