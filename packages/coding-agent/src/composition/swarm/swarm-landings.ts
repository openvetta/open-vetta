import {
	type LandingOutcome,
	type MemberName,
	prepareLanding,
	type RetireDisposition,
	recordCopyContent,
	recordDiscardRestored,
	recordLandingOutcome,
	recordLandingUndone,
} from "@vetta/runtime-swarm";
import type { CodingAgentSwarmHostPort } from "../contracts/index.js";
import type { SwarmKernelAccess } from "./swarm-kernel-access.js";
import type { CodingAgentSwarmActionResult } from "./swarm-session-extension-contract.js";
import { describeError } from "./swarm-tool-text.js";

export type SettledChanges =
	| { readonly ok: true; readonly disposition: RetireDisposition }
	| { readonly ok: false; readonly text: string };

/**
 * Moves workers' changes between their copies and the coordinator's directory (the landing
 * protocol in core-model.md): landings, the land-or-discard before a worker retires, and the
 * user's undo and restore from the landing log.
 */
export class SwarmLandings {
	private landingTail: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly options: {
			readonly kernel: SwarmKernelAccess;
			readonly host?: CodingAgentSwarmHostPort;
			readonly coordinatorCwd: string;
			readonly createId: () => string;
		},
	) {}

	/** Lands one worker's copy; landings run one at a time. */
	land(name: MemberName): Promise<LandingOutcome> {
		const { kernel } = this.options;
		const operation = this.landingTail.then(async (): Promise<LandingOutcome> => {
			const prepared = prepareLanding(kernel.state(), { requestedBy: "coordinator", member: name });
			if (!prepared.ok) throw new Error(describeError(prepared.error));
			const copies = this.requireHost().workingCopies;
			// The host may have removed a long idle copy with nothing to land; this puts it back.
			await copies.open({ workerId: prepared.copyId, coordinatorCwd: this.options.coordinatorCwd });
			// Someone other than the owner (a verifier) may have changed the copy since its last turn.
			const before = await copies.measure(prepared.copyId);
			await kernel.apply(recordCopyContent(kernel.state(), { member: name, content: before }, kernel.ctx()));
			const result = await copies.land(prepared.copyId);
			const outcome: LandingOutcome =
				result.status === "landed"
					? {
							status: "landed",
							files: result.files,
							landingId: result.landingId,
							copyHash: (await copies.measure(prepared.copyId)).hash,
						}
					: result.status === "conflicted"
						? { status: "conflicted", files: result.conflicts.map(({ path }) => path) }
						: { status: "retry", files: result.files };
			await kernel.apply(recordLandingOutcome(kernel.state(), { member: name, outcome }, kernel.ctx()));
			return outcome;
		});
		this.landingTail = operation.catch(() => undefined);
		return operation;
	}

	/** Lands or discards a worker's unlanded changes before it retires. */
	async settle(name: MemberName, action: "land" | "discard" | "none"): Promise<SettledChanges> {
		if (action === "none") return { ok: true, disposition: { kind: "clean" } };
		if (action === "land") {
			const outcome = await this.land(name);
			if (outcome.status === "landed") return { ok: true, disposition: { kind: "clean" } };
			return {
				ok: false,
				text:
					outcome.status === "conflicted"
						? `@${name}'s changes conflict with your directory in ${outcome.files.join(", ")}; it stays until they land or you discard them.`
						: `The user changed ${outcome.files.join(", ")} meanwhile; nothing was written and @${name} stays. Try again.`,
			};
		}
		const member = this.options.kernel.state().members.get(name);
		if (member?.workingCopy?.kind !== "copy") return { ok: true, disposition: { kind: "clean" } };
		await this.requireHost().workingCopies.discard(member.workingCopy.id);
		return {
			ok: true,
			disposition: { kind: "discarded", landingId: this.options.createId(), snapshotRef: member.workingCopy.id },
		};
	}

	async undo(landingId: string): Promise<CodingAgentSwarmActionResult> {
		const { kernel } = this.options;
		const landing = kernel.state().landings.get(landingId);
		if (landing?.kind !== "landed" || landing.status !== "applied") {
			return { ok: false, error: "This landing cannot be undone." };
		}
		const copy = kernel.state().members.get(landing.member)?.workingCopy;
		if (copy?.kind !== "copy") return { ok: false, error: "This landing cannot be undone." };
		const result = await this.requireHost().workingCopies.undo(copy.id, landingId);
		if (result.status === "unavailable") return { ok: false, error: "This landing cannot be undone." };
		if (result.status === "changed") {
			return { ok: false, error: `Changed since the landing: ${result.files.join(", ")}` };
		}
		const after = await this.requireHost()
			.workingCopies.measure(copy.id)
			.catch(() => undefined);
		await kernel.apply(recordLandingUndone(kernel.state(), landingId, kernel.ctx(), after));
		return { ok: true };
	}

	async restoreDiscard(landingId: string): Promise<CodingAgentSwarmActionResult> {
		const { kernel } = this.options;
		const landing = kernel.state().landings.get(landingId);
		if (landing?.kind !== "discarded" || landing.status !== "discarded") {
			return { ok: false, error: "These changes cannot be restored." };
		}
		// Restored changes are landed by the coordinator; without a running swarm nobody would.
		const phase = kernel.state().swarm?.phase.kind;
		if (phase === undefined || phase === "ended") return { ok: false, error: "The swarm has ended." };
		await this.requireHost().workingCopies.restore(landing.snapshotRef);
		await kernel.apply(recordDiscardRestored(kernel.state(), landingId, kernel.ctx()));
		return { ok: true };
	}

	private requireHost(): CodingAgentSwarmHostPort {
		const host = this.options.host;
		if (!host) throw new Error("This session has no working copies to land from.");
		return host;
	}
}
