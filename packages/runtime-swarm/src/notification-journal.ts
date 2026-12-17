/**
 * A durable promise to tell a member that something it is waiting on settled
 * (ADR-0125, rule 4). The notice is persisted before anyone acts on it, so a crash
 * between "decided to notify" and "notified" leaves a record the next run finds.
 */
export interface DurableNotice<TSubject> {
	/** Identity of the fact being reported; recording the same id twice is a no-op. */
	readonly id: string;
	readonly subject: TSubject;
	/** A voided notice stays in the log so it can never be recorded again. */
	readonly cancelled: boolean;
}

export type NoticeLogEntry<TSubject> =
	| { readonly kind: "notice"; readonly notice: DurableNotice<TSubject> }
	| { readonly kind: "stop"; readonly stopped: boolean };

/** Append-only storage of a journal. `read` returns entries in append order. */
export interface NoticeLogPort<TScope, TSubject> {
	read(scope: TScope): Iterable<NoticeLogEntry<TSubject>>;
	append(scope: TScope, entry: NoticeLogEntry<TSubject>): Promise<void>;
}

/** What the receiving side has persisted, read once per query. */
export interface NoticeReceipts<TSubject> {
	/**
	 * Ids of notices a receiver has already taken in. The receiver's own durable
	 * record is the receipt, so taking a notice in and settling it is one write.
	 */
	readonly received: ReadonlySet<string>;
	/** False once the subject moved past the version the notice describes. */
	isCurrent(subject: TSubject): boolean;
}

export interface NotificationJournalOptions<TScope, TSubject> {
	readonly log: NoticeLogPort<TScope, TSubject>;
	/** The member a notice is for. */
	readonly recipientOf: (subject: TSubject) => string;
	readonly receipts: (scope: TScope) => NoticeReceipts<TSubject>;
}

/**
 * Notices are derived again from the log on every read, never from memory, so a
 * restarted process sees exactly what was persisted. A stop flag in the same log
 * holds every notice back until the user starts new work.
 */
export class NotificationJournal<TScope, TSubject> {
	constructor(private readonly options: NotificationJournalOptions<TScope, TSubject>) {}

	isStopped(scope: TScope): boolean {
		let stopped = false;
		for (const entry of this.options.log.read(scope)) if (entry.kind === "stop") stopped = entry.stopped;
		return stopped;
	}

	async stop(scope: TScope): Promise<void> {
		await this.options.log.append(scope, { kind: "stop", stopped: true });
	}

	/**
	 * Lifts a stop. Every notice from before it is voided, and so is each of
	 * `settledMeanwhile`: work that settled during the stop but whose notice was
	 * never written. New work must not revive either.
	 */
	async resume(
		scope: TScope,
		settledMeanwhile: () => Iterable<{ readonly id: string; readonly subject: TSubject }>,
		signal?: AbortSignal,
	): Promise<void> {
		signal?.throwIfAborted();
		if (!this.isStopped(scope)) return;
		for (const settled of settledMeanwhile()) await this.record(scope, settled.id, settled.subject, true);
		for (const notice of this.notices(scope)) {
			if (!notice.cancelled) await this.append(scope, { ...notice, cancelled: true });
		}
		signal?.throwIfAborted();
		await this.options.log.append(scope, { kind: "stop", stopped: false });
	}

	/** Persists the intent to notify. A second call for the same id changes nothing. */
	async record(scope: TScope, id: string, subject: TSubject, cancelled = false): Promise<void> {
		if (this.notices(scope).some((notice) => notice.id === id)) return;
		await this.append(scope, { id, subject, cancelled });
	}

	/** Notices still owed: not voided, not yet received, and about the subject's current version. */
	pending(scope: TScope, recipientId?: string): readonly DurableNotice<TSubject>[] {
		if (this.isStopped(scope)) return [];
		const receipts = this.options.receipts(scope);
		return this.notices(scope).filter(
			(notice) =>
				!notice.cancelled &&
				!receipts.received.has(notice.id) &&
				receipts.isCurrent(notice.subject) &&
				(recipientId === undefined || this.options.recipientOf(notice.subject) === recipientId),
		);
	}

	/** The latest state of each notice, in the order the notices were first recorded. */
	notices(scope: TScope, ids?: readonly string[]): readonly DurableNotice<TSubject>[] {
		const latest = new Map<string, DurableNotice<TSubject>>();
		for (const entry of this.options.log.read(scope)) {
			if (entry.kind === "notice") latest.set(entry.notice.id, entry.notice);
		}
		const all = [...latest.values()];
		if (!ids) return all;
		const wanted = new Set(ids);
		return all.filter((notice) => wanted.has(notice.id));
	}

	private append(scope: TScope, notice: DurableNotice<TSubject>): Promise<void> {
		return this.options.log.append(scope, { kind: "notice", notice });
	}
}
