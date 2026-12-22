import type { DeliveryIntent, LandingOutcome, Participant, Post } from "@vetta/runtime-swarm";
import { postAuthor, postText } from "@vetta/runtime-swarm";

/** What the models read from the swarm: tool results and the nudges that start a worker turn. */

/** A worker turn that starts with nothing new delivered: a resumed or retried turn. */
export const CONTINUE_TEXT = "Continue with your current work.";
export const RESUME_TEXT = "Your last turn was cut short. Pick up where you left off.";
export const RETRY_TEXT = "Your last model request failed. Continue with your current work.";
export const NO_REPLY_TEXT = "(The worker ended its turn without a reply.)";

/**
 * Sandbox mode blocks the network and the system's credential stores, so a command a skill asks
 * for may be unable to run. The wording names no program: the swarm core knows no external agent.
 */
export const SANDBOX_COORDINATOR_NOTE =
	'This session runs commands in a sandbox: the workers\' commands have no network access and cannot read system credentials. A worker whose command needs the network asks for it on that one command with sandbox_permissions: "network" and a justification; a command that needs system credentials, such as the keychain, asks with sandbox_permissions: "unsandboxed". The user approves or denies each request. When a request is denied, the worker stops and reports what it could not do; do not try to work around the sandbox.';
export const SANDBOX_WORKER_NOTE =
	'Your commands run in a sandbox: they have no network access and cannot read system credentials. When a command needs the network, run it with sandbox_permissions: "network" and a one-sentence justification; when it needs system credentials, such as the keychain, use sandbox_permissions: "unsandboxed". The user approves or denies each request. If the user denies it, stop and say in your reply what could not be done and why; do not try to work around the sandbox.';

export interface SpawnedWorker {
	readonly name: string;
	readonly kind: string;
	readonly state: string;
	readonly workingCopy: "copy" | "claims" | "none";
	readonly briefSeq: number;
}

export function spawnedText(
	spawned: readonly SpawnedWorker[],
	options: { readonly sandboxed?: boolean; readonly sharedWorkspace?: boolean } = {},
): string {
	const claims = spawned.filter((worker) => worker.workingCopy === "claims").map((worker) => `@${worker.name}`);
	return [
		`Spawned ${spawned.map((worker) => `@${worker.name}`).join(", ")}. Their replies reach you as board posts; end your turn to wait for them.`,
		"To ask a worker for more, or for another round, send it a question with board_post. Subagent, plugin and MCP tools are switched off for you while the swarm runs.",
		...(claims.length
			? [
					options.sharedWorkspace
						? `${claims.join(", ")} write your directory directly, each inside its own paths. Their edits are already in place when they reply: there is nothing to land, and no undo.`
						: `No working copy could be made here, so ${claims.join(", ")} write the shared directory under write claims: there is no isolation between them.`,
				]
			: []),
		...(options.sandboxed ? [SANDBOX_COORDINATOR_NOTE] : []),
		JSON.stringify(spawned),
	].join("\n");
}

export function landingText(name: string, outcome: LandingOutcome, verified: boolean): string {
	switch (outcome.status) {
		case "landed":
			if (!outcome.landingId) return `@${name} had no changes to land.`;
			return `Landed ${outcome.files.length} files from @${name}${verified ? "" : " (not verified)"}: ${outcome.files.join(", ")}. Landing ${outcome.landingId}.`;
		case "conflicted":
			return `Syncing @${name}'s copy with your directory hit conflicts in ${outcome.files.join(", ")}. Nothing landed; @${name} was asked to resolve them. Land again after it replies.`;
		case "retry":
			return `The user changed ${outcome.files.join(", ")} while @${name}'s changes were landing. Nothing was written; call swarm_land again.`;
	}
}

export function postedText(
	seq: number,
	deliveries: readonly { readonly recipient: Participant; readonly intent: DeliveryIntent }[],
	intent: DeliveryIntent,
): string {
	const lowered = deliveries.filter((delivery) => delivery.intent !== intent);
	return [
		`Posted #${seq} to ${deliveries.map(({ recipient }) => `@${recipient}`).join(", ")}.`,
		...(lowered.length
			? [
					`${lowered.map(({ recipient }) => `@${recipient}`).join(", ")} triggered the work you are on, so there it went out as an inform: it does not wake them or bring a reply. Your final reply this turn already goes to whoever asked you.`,
				]
			: []),
	].join(" ");
}

export function boardPageText(page: { readonly posts: readonly Post[]; readonly hasMore: boolean }): string {
	if (page.posts.length === 0) return "No posts match.";
	return [
		...page.posts.map((post) => `#${post.seq} ${describeAuthor(post)} → ${post.to.join(", ")}\n${postText(post)}`),
		...(page.hasMore ? ["(More posts match; narrow the query or page with afterSeq.)"] : []),
	].join("\n\n");
}

function describeAuthor(post: Post): string {
	const author = postAuthor(post);
	const label = author === "system" || author === "user" ? author : `@${author}`;
	const kind =
		post.source === "model" ? post.intent : post.source === "auto-reply" ? `reply (${post.outcome})` : "notice";
	return `${label} [${kind}]`;
}

/** A kernel error as the model reads it: its kind, then its facts. */
export function describeError(error: { readonly kind: string } & Record<string, unknown>): string {
	const { kind, ...facts } = error;
	const detail = Object.entries(facts)
		.map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`)
		.join("; ");
	return detail ? `${kind} (${detail})` : kind;
}
