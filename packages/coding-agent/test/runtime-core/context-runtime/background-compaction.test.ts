import { createRuntimeObservationPublisher, type RuntimeObservationRecord } from "@vetta/runtime-core";
import { describe, expect, it, vi } from "vitest";
import type { CompactionPreparation, CompactionResult } from "../../../src/compaction/index.js";
import { BackgroundCompaction } from "../../../src/compaction/runtime/background-compaction.js";
import { createFileOps } from "../../../src/compaction/summary-support.js";
import { CODING_AGENT_COMPACTION_PREFIRE_OBSERVATION } from "../../../src/runtime-contracts/context-observability.js";
import type { CodingAgentSessionEntry as SessionEntry } from "../../../src/sessions/index.js";

describe("BackgroundCompaction", () => {
	it("keeps one job for a prefix while the conversation only appends, and hands its result out once", async () => {
		const background = new BackgroundCompaction({ recordFailure: vi.fn() });
		let generations = 0;
		const generate = async () => {
			generations += 1;
			return RESULT;
		};
		const atStart = [entry("a"), entry("b"), entry("c")];
		const job = background.start(atStart, preparation("c"), generate);
		if (!job) throw new Error("job was not started");
		await job.settled;

		const later = background.current([...atStart, entry("d"), entry("e")]);

		expect(later).toBe(job);
		expect(generations).toBe(1);
		expect(background.take(job)).toEqual(RESULT);
		expect(background.take(job)).toBeUndefined();
		expect(background.current([...atStart, entry("d")])).toBeUndefined();
	});

	it("drops and aborts a running job once its prefix is rewritten or compacted", () => {
		for (const changed of [
			[entry("a"), entry("X"), entry("c"), entry("d")],
			[entry("a"), entry("b"), entry("c"), compactionEntry("comp")],
		]) {
			const background = new BackgroundCompaction({ recordFailure: vi.fn() });
			const signals: AbortSignal[] = [];
			background.start([entry("a"), entry("b"), entry("c")], preparation("c"), (signal) => {
				signals.push(signal);
				return new Promise<CompactionResult>(() => undefined);
			});

			expect(background.current(changed)).toBeUndefined();
			expect(signals[0]?.aborted).toBe(true);
		}
	});

	it("counts a failed job against the circuit breaker and keeps it until discarded", async () => {
		let failuresCounted = 0;
		const background = new BackgroundCompaction({
			recordFailure: () => {
				failuresCounted += 1;
			},
		});
		const entries = [entry("a"), entry("b"), entry("c")];
		const job = background.start(entries, preparation("c"), async () => {
			throw new Error("provider unavailable");
		});
		await job?.settled;

		expect(job?.state).toMatchObject({ status: "failed" });
		expect(failuresCounted).toBe(1);
		expect(background.current(entries)).toBe(job);
		if (job) background.discard(job);
		expect(background.current(entries)).toBeUndefined();
	});

	it("aborts the running job on dispose without counting it as a failure", async () => {
		let failuresCounted = 0;
		const background = new BackgroundCompaction({
			recordFailure: () => {
				failuresCounted += 1;
			},
		});
		const job = background.start(
			[entry("a"), entry("b"), entry("c")],
			preparation("c"),
			(signal) =>
				new Promise<CompactionResult>((_resolve, reject) => {
					signal.addEventListener("abort", () => reject(signal.reason), { once: true });
				}),
		);

		background.dispose();
		await job?.settled;

		expect(job?.state).toMatchObject({ status: "failed" });
		expect(failuresCounted).toBe(0);
	});

	it("reports privacy-safe success and failure observations", async () => {
		const records: RuntimeObservationRecord[] = [];
		const observations = createRuntimeObservationPublisher({
			port: {
				record: (record) => {
					records.push(record);
				},
			},
		});
		const background = new BackgroundCompaction({ recordFailure: vi.fn(), observations });
		const entries = [entry("a"), entry("b"), entry("c")];

		await background.start(entries, preparation("c"), async () => RESULT)?.settled;
		await background.start(entries, preparation("c"), async () => {
			throw Object.assign(new Error("secret provider response"), { code: "RATE_LIMIT" });
		})?.settled;

		expect(records.map((record) => record.payload)).toMatchObject([
			{ phase: "cached", tokensBefore: RESULT.tokensBefore },
			{ phase: "failed", failure: { category: "error", errorName: "Error", errorCode: "RATE_LIMIT" } },
		]);
		expect(records.every((record) => record.token === CODING_AGENT_COMPACTION_PREFIRE_OBSERVATION)).toBe(true);
		expect(JSON.stringify(records)).not.toContain("secret provider response");
	});
});

const RESULT: CompactionResult = { summary: "summary", firstKeptEntryId: "c", tokensBefore: 90 };

function preparation(firstKeptEntryId: string): CompactionPreparation {
	return {
		firstKeptEntryId,
		messagesToSummarize: [],
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore: 90,
		fileOps: createFileOps(),
		settings: { enabled: true, reserveTokens: 20, minFreePercent: 20, keepRecentTokens: 0 },
	};
}

function entry(id: string): SessionEntry {
	return { id, type: "message" } as unknown as SessionEntry;
}

function compactionEntry(id: string): SessionEntry {
	return { id, type: "compaction" } as unknown as SessionEntry;
}
