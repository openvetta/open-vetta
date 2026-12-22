import type { ConversationDocument, RuntimeDocumentParticipantContext } from "@vetta/runtime-core";
import { foldSwarmEvents, type SwarmEvent, type SwarmEventType, type SwarmState } from "@vetta/runtime-swarm";
import { z } from "zod";

/**
 * The swarm's records in the coordinator's conversation document (contracts.md「持久化」): one
 * `swarm_*_v1` custom entry per kernel event, each the whole latest version of one entity.
 * Reading validates every entry; writing appends in order, one at a time.
 */
export const SWARM_RECORD_TYPES = [
	"swarm_state_v1",
	"swarm_member_v1",
	"swarm_post_v1",
	"swarm_work_v1",
	"swarm_delivery_v1",
	"swarm_landing_v1",
] as const satisfies readonly SwarmEventType[];

const count = z.number().int().nonnegative();
const time = z.number().finite();
const name = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const participant = z.union([name, z.literal("coordinator")]);
const recipient = z.union([participant, z.literal("all")]);
const asker = z.union([participant, z.literal("user")]);
const strings = z.array(z.string());

const usage = z.object({
	input: z.number().finite(),
	output: z.number().finite(),
	cacheRead: z.number().finite(),
	cacheWrite: z.number().finite(),
	costTotal: z.number().finite(),
});

const phase = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("running") }),
	z.object({
		kind: z.literal("paused"),
		// Swarms could once pause at a spending limit; the next message resumes those like a user's stop.
		reason: z
			.enum(["user-stop", "app-restart", "cost-limit"])
			.transform((reason) => (reason === "cost-limit" ? "user-stop" : reason)),
		at: time,
	}),
	z.object({ kind: z.literal("ending"), at: time }),
	z.object({ kind: z.literal("ended"), at: time }),
]);

const swarm = z.object({
	id: z.string().min(1),
	rev: count,
	startedAt: time,
	phase,
	coordinator: z.discriminatedUnion("kind", [
		z.object({ kind: z.literal("idle") }),
		z.object({ kind: z.literal("working"), integrating: z.array(participant) }),
	]),
	originToolCallId: z.string().nullable().default(null),
	// Swarms from before the choice existed gave every worker a copy where one could be made.
	workspace: z.enum(["copy", "shared"]).default("copy"),
	goal: z.string().nullable().default(null),
	tasks: z
		.array(
			z.object({
				id: count.min(1),
				title: z.string(),
				worker: name.nullable(),
				status: z.enum(["pending", "in_progress", "done", "cancelled"]),
			}),
		)
		.default([]),
});

const wait = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("background-command"), label: z.string(), since: time, reminded: z.boolean() }),
	z.object({ kind: z.literal("browser-profile"), profileId: z.string(), since: time }),
]);

const activity = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("queued") }),
	z.object({
		kind: z.literal("working"),
		integrating: z.array(participant),
		retry: z.object({ used: count, max: count }).nullable(),
	}),
	z.object({ kind: z.literal("idle") }),
	z.object({ kind: z.literal("waiting"), wait }),
	z.object({
		kind: z.literal("blocked"),
		reason: z.discriminatedUnion("kind", [
			z.object({ kind: z.literal("sync-conflict"), files: strings }),
			z.object({ kind: z.literal("retry-exhausted"), message: z.string() }),
		]),
	}),
	z.object({ kind: z.literal("retired"), at: time }),
]);

const memberBase = {
	name,
	rev: count,
	colorIndex: count,
	hiveSlot: count,
	spawnedAt: time,
	title: z.string().nullable(),
	model: z.string().nullable(),
	session: z.object({ id: z.string().min(1), file: z.string().min(1) }).nullable(),
	activity,
	usage,
	todoProgress: z.object({ done: count, total: count }).nullable(),
	todos: z.array(z.object({ content: z.string(), status: z.enum(["pending", "in_progress", "done"]) })).default([]),
	unfinishedTurn: z.boolean(),
	ranBackgroundCommand: z.boolean().default(false),
};

const member = z.discriminatedUnion("kind", [
	z.object({
		...memberBase,
		kind: z.literal("general"),
		workingCopy: z.discriminatedUnion("kind", [
			z.object({
				kind: z.literal("copy"),
				id: z.string().min(1),
				copyKind: z.enum(["git-worktree", "clone"]),
				path: z.string(),
				cwd: z.string(),
				version: z.object({ hash: z.string(), files: count.default(0), sinceSeq: count }),
				cleanHash: z.string().nullable(),
			}),
			z.object({
				kind: z.literal("claims"),
				reason: z.enum([
					"no-cheap-clone",
					"git-unavailable",
					"unborn-repository",
					"copies-inside-directory",
					"shared-workspace",
				]),
				paths: strings,
			}),
		]),
	}),
	z.object({ ...memberBase, kind: z.enum(["readonly", "verifier"]), workingCopy: z.null() }),
]);

const postBase = { seq: count.min(1), at: time };

const post = z.discriminatedUnion("source", [
	z.object({
		...postBase,
		source: z.literal("model"),
		author: participant,
		to: z.array(recipient),
		intent: z.enum(["question", "inform"]),
		text: z.string(),
	}),
	z.object({
		...postBase,
		source: z.literal("auto-reply"),
		author: participant,
		to: z.array(asker),
		workIds: z.array(count),
		outcome: z.enum(["done", "failed"]),
		text: z.string(),
	}),
	z.object({
		...postBase,
		source: z.literal("system"),
		to: z.array(participant),
		notice: z.discriminatedUnion("kind", [
			z.object({ kind: z.literal("all-idle") }),
			z.object({ kind: z.literal("long-command"), member: name, label: z.string(), since: time }),
			z.object({ kind: z.literal("sync-conflict"), member: name, files: strings }),
			z.object({
				kind: z.literal("landed"),
				member: name,
				landingId: z.string(),
				files: strings,
				verified: z.boolean(),
				verdictOutdated: z.boolean().default(false),
			}),
			z.object({ kind: z.literal("discarded"), member: name, landingId: z.string() }),
			z.object({ kind: z.literal("restored"), member: name, landingId: z.string() }),
			z.object({ kind: z.literal("retired"), member: name }),
		]),
	}),
	z.object({
		...postBase,
		source: z.literal("user-directive"),
		to: z.tuple([z.literal("coordinator")]),
		member: name,
		excerpt: z.string(),
	}),
]);

const work = z.object({
	id: count.min(1),
	rev: count,
	assignee: participant,
	asker,
	triggerSeq: count,
	parents: z.array(count),
	directive: z.string().nullable(),
	retry: z.object({ maxAutomaticRetries: count, automaticRetries: count }),
	status: z.enum(["pending", "active", "done", "failed", "void"]),
});

const delivery = z.object({
	seq: count.min(1),
	recipient: participant,
	rev: count,
	status: z.enum(["pending", "delivered", "void"]),
	wakes: z.boolean(),
});

const landing = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("landed"),
		id: z.string().min(1),
		rev: count,
		member: name,
		files: strings,
		verified: z.boolean(),
		verdictOutdated: z.boolean().default(false),
		at: time,
		status: z.enum(["applied", "undone"]),
	}),
	z.object({
		kind: z.literal("discarded"),
		id: z.string().min(1),
		rev: count,
		member: name,
		snapshotRef: z.string().min(1),
		at: time,
		status: z.enum(["discarded", "restored"]),
	}),
]);

const swarmId = z.string().min(1);
const SwarmEventSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("swarm_state_v1"), swarmId, swarm }),
	z.object({ type: z.literal("swarm_member_v1"), swarmId, member }),
	z.object({ type: z.literal("swarm_post_v1"), swarmId, post }),
	z.object({ type: z.literal("swarm_work_v1"), swarmId, work }),
	z.object({ type: z.literal("swarm_delivery_v1"), swarmId, delivery }),
	z.object({ type: z.literal("swarm_landing_v1"), swarmId, landing }),
]);

const RECORD_TYPES: ReadonlySet<string> = new Set(SWARM_RECORD_TYPES);

/**
 * The swarms before the current one, oldest first. The kernel's fold keeps only the latest swarm, so each
 * earlier one is folded from its own records.
 */
export function foldEarlierSwarms(events: readonly SwarmEvent[], currentId: string | undefined): SwarmState[] {
	const bySwarm = new Map<string, SwarmEvent[]>();
	for (const event of events) {
		if (event.swarmId === currentId) continue;
		const group = bySwarm.get(event.swarmId);
		if (group) group.push(event);
		else bySwarm.set(event.swarmId, [event]);
	}
	return [...bySwarm.values()]
		.map((group) => foldSwarmEvents(group))
		.filter((state) => state.swarm !== undefined)
		.sort((a, b) => (a.swarm?.startedAt ?? 0) - (b.swarm?.startedAt ?? 0));
}

/** A record as the kernel reads it, or the reason it was rejected. */
export function parseSwarmRecord(
	customType: string,
	data: unknown,
): { readonly ok: true; readonly event: SwarmEvent } | { readonly ok: false; readonly error: string } {
	const parsed = SwarmEventSchema.safeParse(data);
	if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) };
	if (parsed.data.type !== customType) return { ok: false, error: `type ${parsed.data.type} under ${customType}` };
	// The schema checks every field the kernel reads; brands are nominal only.
	return { ok: true, event: parsed.data as unknown as SwarmEvent };
}

export interface SwarmRecordLogOptions {
	readonly createEntryId: () => string;
	readonly now?: () => number;
	readonly onIssue?: (message: string) => void;
	readonly onWriteError?: (error: unknown) => void;
}

/** Reads the swarm's records once when the session opens, then only appends. */
export class SwarmRecordLog {
	private context: RuntimeDocumentParticipantContext | undefined;
	private tail: Promise<void> = Promise.resolve();
	private closed = false;

	constructor(private readonly options: SwarmRecordLogOptions) {}

	/** Every valid swarm record in document order. Invalid ones are reported and skipped. */
	read(document: ConversationDocument): SwarmEvent[] {
		const events: SwarmEvent[] = [];
		for (const entry of document.entries) {
			if (entry.type !== "custom" || !RECORD_TYPES.has(entry.customType)) continue;
			const parsed = parseSwarmRecord(entry.customType, entry.data);
			if (parsed.ok) events.push(parsed.event);
			else this.options.onIssue?.(`Invalid ${entry.customType} entry "${entry.id}": ${parsed.error}`);
		}
		return events;
	}

	bind(context: RuntimeDocumentParticipantContext): void {
		this.context = context;
	}

	/** Queues the records behind every earlier write; returns once these are written. */
	append(events: readonly SwarmEvent[]): Promise<void> {
		const context = this.context;
		if (!context || this.closed || events.length === 0) return this.tail;
		const now = this.options.now ?? Date.now;
		const write = this.tail.then(async () => {
			for (const event of events) {
				await context.appendCustomEntry({
					entryId: this.options.createEntryId(),
					customType: event.type,
					data: event,
					timestamp: new Date(now()).toISOString(),
				});
			}
		});
		this.tail = write.catch((error: unknown) => this.options.onWriteError?.(error));
		return this.tail;
	}

	flush(): Promise<void> {
		return this.tail;
	}

	async close(): Promise<void> {
		await this.tail;
		this.closed = true;
		this.context = undefined;
	}
}
