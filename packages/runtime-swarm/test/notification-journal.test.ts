import { describe, expect, it } from "vitest";
import { type NoticeLogEntry, NotificationJournal } from "../src/index.js";

interface Work {
	readonly id: string;
	readonly revision: number;
	readonly askedBy: string;
}

/** One swarm's durable state: the notice log plus the work items that hold receipts. */
function createScope() {
	return {
		log: [] as NoticeLogEntry<Work>[],
		revisions: new Map<string, number>(),
		received: new Set<string>(),
	};
}
type Scope = ReturnType<typeof createScope>;

/** A fresh journal over the same persisted scope, as after a process restart. */
function openJournal() {
	return new NotificationJournal<Scope, Work>({
		log: {
			read: (scope) => scope.log,
			append: async (scope, entry) => {
				scope.log.push(entry);
			},
		},
		recipientOf: (work) => work.askedBy,
		receipts: (scope) => ({
			received: scope.received,
			isCurrent: (work) => scope.revisions.get(work.id) === work.revision,
		}),
	});
}

function settle(scope: Scope, work: Work): Work {
	scope.revisions.set(work.id, work.revision);
	return work;
}

describe("durable notification journal", () => {
	it("finds a recorded notice after a crash and records it only once", async () => {
		const scope = createScope();
		const work = settle(scope, { id: "w1", revision: 1, askedBy: "coordinator" });
		await openJournal().record(scope, "w1@1", work);
		// Crash before the recipient was woken: the next process still owes the notice.
		const restarted = openJournal();
		await restarted.record(scope, "w1@1", work);
		expect(restarted.pending(scope).map((notice) => notice.id)).toEqual(["w1@1"]);
		expect(scope.log).toHaveLength(1);
	});

	it("stops owing a notice once the receiver's own record holds its id", async () => {
		const scope = createScope();
		await openJournal().record(scope, "w1@1", settle(scope, { id: "w1", revision: 1, askedBy: "coordinator" }));
		scope.received.add("w1@1");
		expect(openJournal().pending(scope)).toEqual([]);
	});

	it("drops a notice about a version the work has already moved past", async () => {
		const scope = createScope();
		const journal = openJournal();
		await journal.record(scope, "w1@1", settle(scope, { id: "w1", revision: 1, askedBy: "coordinator" }));
		scope.revisions.set("w1", 2);
		expect(journal.pending(scope)).toEqual([]);
	});

	it("hands each member only the notices addressed to it", async () => {
		const scope = createScope();
		const journal = openJournal();
		await journal.record(scope, "a", settle(scope, { id: "a", revision: 0, askedBy: "coordinator" }));
		await journal.record(scope, "b", settle(scope, { id: "b", revision: 0, askedBy: "frontend" }));
		expect(journal.pending(scope, "frontend").map((notice) => notice.id)).toEqual(["b"]);
		expect(journal.pending(scope).map((notice) => notice.id)).toEqual(["a", "b"]);
	});

	it("holds every notice while stopped, across a restart", async () => {
		const scope = createScope();
		await openJournal().stop(scope);
		const restarted = openJournal();
		await restarted.record(scope, "w1@1", settle(scope, { id: "w1", revision: 1, askedBy: "coordinator" }));
		expect(restarted.isStopped(scope)).toBe(true);
		expect(restarted.pending(scope)).toEqual([]);
	});

	it("voids old notices and work that settled during the stop when new work resumes", async () => {
		const scope = createScope();
		const journal = openJournal();
		const before = settle(scope, { id: "before", revision: 1, askedBy: "coordinator" });
		const during = settle(scope, { id: "during", revision: 1, askedBy: "coordinator" });
		await journal.record(scope, "before@1", before);
		await journal.stop(scope);
		await journal.resume(scope, () => [{ id: "during@1", subject: during }]);
		await journal.record(scope, "during@1", during);
		await journal.record(scope, "before@1", before);
		expect(journal.isStopped(scope)).toBe(false);
		expect(journal.pending(scope)).toEqual([]);
		expect(journal.notices(scope).map((notice) => [notice.id, notice.cancelled])).toEqual([
			["before@1", true],
			["during@1", true],
		]);
	});

	it("leaves a running journal untouched when resume is called without a stop", async () => {
		const scope = createScope();
		const journal = openJournal();
		await journal.record(scope, "w1@1", settle(scope, { id: "w1", revision: 1, askedBy: "coordinator" }));
		await journal.resume(scope, () => {
			throw new Error("not consulted when nothing was stopped");
		});
		expect(journal.pending(scope).map((notice) => notice.id)).toEqual(["w1@1"]);
	});

	it("keeps the stop in place when resume is aborted before it finishes", async () => {
		const scope = createScope();
		const journal = openJournal();
		await journal.stop(scope);
		const controller = new AbortController();
		controller.abort();
		await expect(journal.resume(scope, () => [], controller.signal)).rejects.toThrow();
		expect(journal.isStopped(scope)).toBe(true);
	});
});
