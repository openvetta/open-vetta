/** `question` wakes the recipient and opens work for it; `inform` waits until its next run. */
export type DeliveryIntent = "question" | "inform";

/** The work a member is handling in the turn that sends a message. */
export interface WorkInProgress {
	/** The member whose question this work answers, if it answers one. */
	readonly askedBy?: string;
	/** Members whose returned replies this work is integrating. */
	readonly integratingRepliesFrom: readonly string[];
}

/**
 * The intent a message actually carries to one recipient (ADR-0141).
 *
 * The final reply of the current work already reaches whoever triggered it. A
 * `question` back to that member would start them again, and their answer would
 * start this member again: an echo that no wait graph sees, because neither side
 * is waiting. So a `question` to a trigger of the current work goes out as
 * `inform`. Other recipients of the same message keep the intent the sender chose.
 */
export function deliveryIntentFor(
	requested: DeliveryIntent,
	recipientId: string,
	work: WorkInProgress | undefined,
): DeliveryIntent {
	if (requested !== "question" || !work) return requested;
	const triggeredByRecipient = work.askedBy === recipientId || work.integratingRepliesFrom.includes(recipientId);
	return triggeredByRecipient ? "inform" : requested;
}
