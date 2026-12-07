import { type RuntimeObservationPublisher, runtimeObservationFailure } from "@vetta/runtime-core";
import { CODING_AGENT_COMPACTION_PREFIRE_OBSERVATION } from "../../runtime-contracts/context-observability.js";
import type { CodingAgentSessionEntry as SessionEntry } from "../../sessions/index.js";
import { type CompactionPreparation, type CompactionResult, fingerprintCompactionPrefix } from "../index.js";

export type BackgroundCompactionState =
	| { readonly status: "running" }
	| { readonly status: "ready"; readonly result: CompactionResult }
	| { readonly status: "failed"; readonly error: unknown };

/** One summary of a fixed history prefix, generated while the conversation keeps going. */
export interface BackgroundCompactionJob {
	readonly preparation: CompactionPreparation;
	readonly state: BackgroundCompactionState;
	/** Resolves once the job stops running. Never rejects. */
	readonly settled: Promise<void>;
	/** True once a model call has waited for this job at the hard limit and given up. */
	readonly waitedAtHardLimit: boolean;
}

export interface BackgroundCompactionOptions {
	/** Called when a job fails on its own, not when it is dropped or disposed. */
	readonly recordFailure: () => void;
	readonly observations?: RuntimeObservationPublisher;
}

interface MutableJob extends BackgroundCompactionJob {
	state: BackgroundCompactionState;
	settled: Promise<void>;
	waitedAtHardLimit: boolean;
	readonly fingerprint: string;
	readonly controller: AbortController;
}

/**
 * Holds at most one compaction job per conversation. A job stays usable while the history it
 * summarizes still leads the conversation, so turns that only append keep the same job; a rewind,
 * an edit or a committed compaction drops it.
 */
export class BackgroundCompaction {
	private job: MutableJob | undefined;
	private disposed = false;

	constructor(private readonly options: BackgroundCompactionOptions) {}

	/**
	 * The job still valid for `entries`, in any state. An outdated job is dropped and aborted; a
	 * failed one stays until the caller has reported it and calls {@link discard}.
	 */
	current(entries: readonly SessionEntry[]): BackgroundCompactionJob | undefined {
		const job = this.job;
		if (!job) return undefined;
		if (this.leads(job, entries)) return job;
		this.drop(job);
		return undefined;
	}

	/** Forgets a job so the next model call may start a fresh one. */
	discard(job: BackgroundCompactionJob): void {
		if (job === this.job) this.drop(this.job);
	}

	start(
		entries: readonly SessionEntry[],
		preparation: CompactionPreparation,
		generate: (signal: AbortSignal) => Promise<CompactionResult>,
	): BackgroundCompactionJob | undefined {
		if (this.disposed) return undefined;
		if (this.job) this.drop(this.job);
		const fingerprint = fingerprintCompactionPrefix(entries, preparation.firstKeptEntryId);
		if (!fingerprint) return undefined;
		const controller = new AbortController();
		const job: MutableJob = {
			preparation,
			fingerprint,
			controller,
			state: { status: "running" },
			waitedAtHardLimit: false,
			settled: Promise.resolve(),
		};
		job.settled = this.run(job, generate);
		this.job = job;
		return job;
	}

	/** Remembers that a model call gave up waiting for the job, so later calls proceed without it. */
	markWaitedAtHardLimit(job: BackgroundCompactionJob): void {
		if (job === this.job) this.job.waitedAtHardLimit = true;
	}

	/** Hands out a ready job's result once; the job is gone afterwards. */
	take(job: BackgroundCompactionJob): CompactionResult | undefined {
		if (job !== this.job || job.state.status !== "ready") return undefined;
		this.job = undefined;
		return job.state.result;
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		if (this.job) this.drop(this.job);
	}

	private async run(job: MutableJob, generate: (signal: AbortSignal) => Promise<CompactionResult>): Promise<void> {
		const signal = job.controller.signal;
		try {
			const result = await generate(signal);
			signal.throwIfAborted();
			job.state = { status: "ready", result };
			this.options.observations?.record(CODING_AGENT_COMPACTION_PREFIRE_OBSERVATION, {
				phase: "cached",
				tokensBefore: result.tokensBefore,
			});
		} catch (error) {
			job.state = { status: "failed", error };
			this.options.observations?.record(CODING_AGENT_COMPACTION_PREFIRE_OBSERVATION, {
				phase: signal.aborted ? "cancelled" : "failed",
				failure: runtimeObservationFailure(error, signal),
			});
			if (!signal.aborted) this.options.recordFailure();
		}
	}

	private leads(job: MutableJob, entries: readonly SessionEntry[]): boolean {
		if (entries.at(-1)?.type === "compaction") return false;
		return fingerprintCompactionPrefix(entries, job.preparation.firstKeptEntryId) === job.fingerprint;
	}

	private drop(job: MutableJob): void {
		job.controller.abort(new Error("Background compaction was superseded"));
		if (this.job === job) this.job = undefined;
	}
}
