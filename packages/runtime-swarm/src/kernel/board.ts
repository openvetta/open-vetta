import { type DeliveryIntent, deliveryIntentFor, type WorkInProgress } from "../delivery-intent.js";
import type { Post, SwarmContext, SwarmState, Work, WorkId } from "./model.js";
import { DIRECTIVE_EXCERPT_CHARS, MAX_QUESTIONS_PER_WORK } from "./model.js";
import type { MemberName, Participant, Recipient } from "./names.js";
import { parseRecipient } from "./names.js";
import { liveMembers, worksOf } from "./queries.js";
import { type SwarmResult, SwarmTx } from "./transaction.js";

export interface PostInput {
	readonly author: Participant;
	/** Member names, `coordinator` or `all`, with or without `@`. */
	readonly to: readonly string[];
	readonly intent: DeliveryIntent;
	readonly text: string;
}

export type PostError =
	| { readonly kind: "no-swarm" }
	| { readonly kind: "author-not-in-swarm" }
	| { readonly kind: "empty-text" }
	| { readonly kind: "invalid-recipient"; readonly name: string }
	| { readonly kind: "unknown-recipient"; readonly name: string }
	| { readonly kind: "retired-recipient"; readonly name: string }
	/** Every recipient was the author itself. */
	| { readonly kind: "no-recipients" };

export type PostResult = SwarmResult<
	{
		readonly post: Post;
		/** The intent each recipient actually gets, after the echo cut. */
		readonly deliveries: readonly { readonly recipient: Participant; readonly intent: DeliveryIntent }[];
	},
	PostError
>;

/**
 * Writes a post and routes it by mention. A `question` opens work for each
 * recipient and wakes those on standby; an `inform` waits for their next turn. A
 * `question` back to whoever triggered the author's current work goes out as
 * `inform` (ADR-0141), and the author's current work stays open until the work it
 * asked for closes. Following up on a reply is not an echo: the coordinator may always
 * question the worker again, a worker up to `MAX_QUESTIONS_PER_WORK` times per piece of work.
 */
export function routePost(state: SwarmState, input: PostInput, ctx: SwarmContext): PostResult {
	const swarm = state.swarm;
	if (!swarm || swarm.phase.kind === "ended") return { ok: false, error: { kind: "no-swarm" } };
	if (input.author !== "coordinator") {
		const activity = state.members.get(input.author)?.activity.kind;
		if (activity === undefined || activity === "retired")
			return { ok: false, error: { kind: "author-not-in-swarm" } };
	}
	if (input.text.trim() === "") return { ok: false, error: { kind: "empty-text" } };

	const to: Recipient[] = [];
	for (const raw of input.to) {
		const parsed = parseRecipient(raw);
		if (!parsed.ok) return { ok: false, error: { kind: "invalid-recipient", name: raw } };
		const recipient = parsed.recipient;
		if (recipient !== "all" && recipient !== "coordinator") {
			const member = state.members.get(recipient);
			if (!member) return { ok: false, error: { kind: "unknown-recipient", name: recipient } };
			if (member.activity.kind === "retired")
				return { ok: false, error: { kind: "retired-recipient", name: recipient } };
		}
		if (!to.includes(recipient)) to.push(recipient);
	}
	const recipients = expandRecipients(state, input.author, to);
	if (recipients.length === 0) return { ok: false, error: { kind: "no-recipients" } };

	const current = currentWork(state, input.author);
	const tx = new SwarmTx(state, ctx);
	const post = tx.post({ source: "model", author: input.author, to, intent: input.intent, text: input.text });
	const deliveries = recipients.map((recipient) => {
		const intent = current.inProgress.reduce<DeliveryIntent>(
			(intent, work) => deliveryIntentFor(intent, recipient, work),
			input.intent,
		);
		tx.deliver(post.seq, recipient, intent === "question");
		if (intent === "question") {
			tx.addWork({ assignee: recipient, asker: input.author, triggerSeq: post.seq, parents: current.ids });
			tx.wake(recipient);
		}
		return { recipient, intent };
	});
	return { ok: true, ...tx.decision(), post, deliveries };
}

/** `all` means every member still in the swarm, the coordinator included; nobody posts to itself. */
function expandRecipients(state: SwarmState, author: Participant, to: readonly Recipient[]): Participant[] {
	const result = new Set<Participant>();
	for (const recipient of to) {
		if (recipient !== "all") result.add(recipient);
		else {
			result.add("coordinator");
			for (const member of liveMembers(state)) result.add(member.name);
		}
	}
	result.delete(author);
	return [...result];
}

/** The work the author is handling this turn, as the echo cut sees it. */
function currentWork(
	state: SwarmState,
	author: Participant,
): { readonly inProgress: readonly WorkInProgress[]; readonly ids: readonly WorkId[] } {
	const activity = author === "coordinator" ? state.swarm?.coordinator : state.members.get(author)?.activity;
	if (activity?.kind !== "working") return { inProgress: [], ids: [] };
	const works = worksOf(state, author, "active");
	// Whoever answers cannot question the asker back, so only the asker can keep an exchange going. The
	// coordinator hands out rework that way; two workers get a few rounds, then their questions stop waking.
	const integratingRepliesFrom =
		author === "coordinator"
			? []
			: activity.integrating.filter((member) => !mayFollowUp(state, author, member, works));
	const inProgress: WorkInProgress[] = works.length
		? works.map((work) => ({ askedBy: work.asker === "user" ? undefined : work.asker, integratingRepliesFrom }))
		: [{ integratingRepliesFrom }];
	return { inProgress, ids: works.map((work) => work.id) };
}

/** The author still has open work it is asking for, and has not asked `member` too often on its behalf. */
function mayFollowUp(state: SwarmState, author: Participant, member: Participant, works: readonly Work[]): boolean {
	if (works.length === 0) return false;
	let asked = 0;
	for (const other of state.works.values()) {
		if (other.asker !== author || other.assignee !== member) continue;
		if (works.some((work) => other.parents.includes(work.id))) asked += 1;
	}
	return asked < MAX_QUESTIONS_PER_WORK;
}

export type DirectMessageError =
	| { readonly kind: "swarm-not-running" }
	| { readonly kind: "unknown-member"; readonly name: string }
	| { readonly kind: "retired-member"; readonly name: string };

export type DirectMessageResult = SwarmResult<
	{
		/** Insert this into the worker's running turn at the next tool-call gap; null when it was woken instead. */
		readonly steer: string | null;
	},
	DirectMessageError
>;

/**
 * The user messages a worker directly. The message stays off the board and opens
 * work whose reply goes to the user; the coordinator gets an inform quoting its
 * start, so its plan does not fork, but is not woken.
 */
export function directMessage(
	state: SwarmState,
	input: { readonly member: MemberName; readonly text: string },
	ctx: SwarmContext,
): DirectMessageResult {
	if (state.swarm?.phase.kind !== "running") return { ok: false, error: { kind: "swarm-not-running" } };
	const member = state.members.get(input.member);
	if (!member) return { ok: false, error: { kind: "unknown-member", name: input.member } };
	if (member.activity.kind === "retired") return { ok: false, error: { kind: "retired-member", name: input.member } };

	const tx = new SwarmTx(state, ctx);
	const notice = tx.post({
		source: "user-directive",
		to: ["coordinator"],
		member: member.name,
		excerpt: excerpt(input.text, DIRECTIVE_EXCERPT_CHARS),
	});
	tx.deliver(notice.seq, "coordinator", false);
	const working = member.activity.kind === "working";
	tx.addWork({
		assignee: member.name,
		asker: "user",
		triggerSeq: notice.seq,
		directive: input.text,
		status: working ? "active" : "pending",
	});
	if (!working) tx.wake(member.name);
	return { ok: true, ...tx.decision(), steer: working ? input.text : null };
}

export function excerpt(text: string, max: number): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}
