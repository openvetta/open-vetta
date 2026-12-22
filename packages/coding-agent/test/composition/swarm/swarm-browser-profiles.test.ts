import { dirname } from "node:path";
import { resolveSessionIdFromPath } from "@vetta/runtime-node/conversation";
import { afterEach, describe, expect, it } from "vitest";
import type { CodingAgentSwarmHostPort, CodingAgentSwarmLease } from "../../../src/composition/contracts/index.js";
import { CODING_AGENT_SWARM_HOLD_BROWSER_PROFILE } from "../../../src/composition/swarm/swarm-session-extension-contract.js";
import { CODING_AGENT_WORK_STOP_ALL } from "../../../src/execution/background/background-work-session-extension-contract.js";
import {
	assistantTurns,
	createSwarmHarness,
	lastMessage,
	type ModelCall,
	type ScriptedTurn,
	type SwarmHarness,
} from "./swarm-harness.js";

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

/** One holder per profile, the rest first come, first served: the shape of the desktop's lease registry. */
class FakeProfileLeases
	implements Pick<CodingAgentSwarmHostPort, "acquireBrowserProfileLease" | "listBrowserProfileWaits">
{
	holder: string | undefined;
	private readonly waiters: { holder: string; grant: () => void }[] = [];

	acquireBrowserProfileLease: CodingAgentSwarmHostPort["acquireBrowserProfileLease"] = (request) => {
		if (this.holder === undefined) {
			this.holder = request.holder;
			return Promise.resolve(this.lease());
		}
		return new Promise<CodingAgentSwarmLease>((resolve, reject) => {
			const waiter = { holder: request.holder, grant: () => resolve(this.lease()) };
			this.waiters.push(waiter);
			request.signal?.addEventListener(
				"abort",
				() => {
					this.waiters.splice(this.waiters.indexOf(waiter), 1);
					reject(request.signal?.reason);
				},
				{ once: true },
			);
		});
	};

	listBrowserProfileWaits = () => [];

	private lease(): CodingAgentSwarmLease {
		let released = false;
		return {
			release: () => {
				if (released) return;
				released = true;
				const next = this.waiters.shift();
				this.holder = next?.holder;
				next?.grant();
			},
		};
	}
}

const LONG = 60_000;

/** The coordinator spawns @alpha and @beta at once; @alpha's turn takes `alphaMs`, @beta's stalls. */
function twoWorkers(alphaMs: number) {
	return (call: ModelCall): ScriptedTurn => {
		if (call.speaker.kind === "worker") {
			if (assistantTurns(call.context) > 0) return { text: `${call.speaker.name} done` };
			return { text: `${call.speaker.name} done`, delayMs: call.speaker.name === "alpha" ? alphaMs : LONG };
		}
		if (lastMessage(call.context)?.role === "toolResult") return { text: "Waiting for the workers." };
		return {
			toolCalls: [
				{
					id: "spawn",
					name: "swarm_spawn",
					arguments: {
						goal: "Ship it",
						workers: [
							{ name: "alpha", kind: "general", brief: "Use the logged-in browser." },
							{ name: "beta", kind: "general", brief: "Use the logged-in browser too." },
						],
					},
				},
			],
		};
	};
}

function member(harness: SwarmHarness, name: string) {
	return harness.latestView()?.members.find((entry) => entry.name === name);
}

function sessionIdOf(harness: SwarmHarness, name: string): string {
	const file = member(harness, name)?.sessionFile;
	if (!file) throw new Error(`@${name} has no session yet`);
	const id = resolveSessionIdFromPath(dirname(file), file);
	if (!id) throw new Error(`Cannot read @${name}'s session id from ${file}`);
	return id;
}

function hold(harness: SwarmHarness, worker: string) {
	return harness.session.invokeExtension(CODING_AGENT_SWARM_HOLD_BROWSER_PROFILE, {
		workerSessionId: sessionIdOf(harness, worker),
		namespace: "plugin.shop",
		profileId: "work",
	});
}

describe("a persistent browser profile in a swarm", () => {
	it(
		"is held by one worker for its whole turn while the other waits, then passes on when the turn ends",
		{ timeout: 30_000 },
		async () => {
			const leases = new FakeProfileLeases();
			const harness = await createSwarmHarness({ script: twoWorkers(1_500), browserProfileLeases: leases });
			harnesses.push(harness);
			await harness.session.prompt("Use the browser.");
			await harness.until(
				() => Boolean(member(harness, "alpha")?.sessionFile && member(harness, "beta")?.sessionFile),
				"both workers to open their sessions",
			);

			expect(await hold(harness, "alpha")).toEqual({ ok: true });
			const alphaSession = sessionIdOf(harness, "alpha");
			expect(leases.holder).toBe(alphaSession);
			// Again in the same turn: already held, no second wait.
			expect(await hold(harness, "alpha")).toEqual({ ok: true });

			const betaHold = hold(harness, "beta");
			await harness.until(() => member(harness, "beta")?.state.kind === "waiting", "@beta to wait for the profile");
			expect(member(harness, "beta")?.state).toMatchObject({
				kind: "waiting",
				wait: { kind: "browser-profile", profileId: "work" },
			});
			expect(harness.latestView()?.members.find(({ name }) => name === "alpha")?.state.kind).toBe("working");

			// @alpha's turn ends: the profile passes to @beta, which works again.
			expect(await betaHold).toEqual({ ok: true });
			expect(leases.holder).toBe(sessionIdOf(harness, "beta"));
			await harness.until(() => member(harness, "beta")?.state.kind === "working", "@beta to work again");
			expect(harness.posts.some((post) => post.source === "system" && post.notice.kind === "all-idle")).toBe(false);

			// Pausing ends @beta's turn and with it the hold. Stop once the coordinator has taken in
			// @alpha's reply: a coordinator turn that starts after a pause resumes the swarm.
			await harness.until(
				() => harness.latestView()?.coordinator.kind === "idle" && !harness.session.readState().isStreaming,
				"the coordinator to settle",
			);
			await harness.session.invokeExtension(CODING_AGENT_WORK_STOP_ALL, undefined);
			await harness.until(() => harness.latestView()?.phase.kind === "paused", "the pause");
			expect(leases.holder).toBeUndefined();
		},
	);

	it("gives up the wait when the swarm pauses before the profile is free", { timeout: 30_000 }, async () => {
		const leases = new FakeProfileLeases();
		leases.holder = "someone-else";
		const harness = await createSwarmHarness({ script: twoWorkers(LONG), browserProfileLeases: leases });
		harnesses.push(harness);
		await harness.session.prompt("Use the browser.");
		await harness.until(() => Boolean(member(harness, "alpha")?.sessionFile), "@alpha to open its session");

		const waiting = hold(harness, "alpha");
		await harness.until(() => member(harness, "alpha")?.state.kind === "waiting", "@alpha to wait");
		await harness.session.invokeExtension(CODING_AGENT_WORK_STOP_ALL, undefined);

		expect(await waiting).toMatchObject({ ok: false });
		expect(leases.holder).toBe("someone-else");
		await harness.until(() => member(harness, "alpha")?.state.kind === "paused", "@alpha to pause");
	});

	it(
		"holds the saved login a worker's agent-browser command opens, so a second worker waits for the whole turn",
		{ timeout: 30_000 },
		async () => {
			const leases = new FakeProfileLeases();
			const open = (name: string) =>
				`agent-browser --session "$VETTA_AGENT_SESSION_ID" --restore shop open https://shop.test/${name}`;
			const harness = await createSwarmHarness({
				browserProfileLeases: leases,
				script: (call) => {
					if (call.speaker.kind === "worker") {
						const name = call.speaker.name;
						const turn = assistantTurns(call.context);
						if (turn === 0) {
							return {
								toolCalls: [{ id: `${name}-open`, name: "bash", arguments: { command: open(name) } }],
								// @beta asks second, once @alpha holds the login.
								delayMs: name === "beta" ? 400 : 0,
							};
						}
						return { text: `${name} done`, delayMs: name === "alpha" ? 1_500 : 0 };
					}
					if (lastMessage(call.context)?.role === "toolResult") return { text: "Waiting for the workers." };
					return twoWorkers(0)(call);
				},
			});
			harnesses.push(harness);
			await harness.session.prompt("Use the shop login.");

			await harness.until(() => member(harness, "beta")?.state.kind === "waiting", "@beta to wait for the login");
			expect(member(harness, "beta")?.state).toMatchObject({
				kind: "waiting",
				wait: { kind: "browser-profile", profileId: "shop" },
			});
			expect(leases.holder).toBe(sessionIdOf(harness, "alpha"));
			// @beta's command has not run while it waits.
			const betaRan = () =>
				harness.calls.some(
					(call) =>
						call.speaker.kind === "worker" &&
						call.speaker.name === "beta" &&
						lastMessage(call.context)?.role === "toolResult",
				);
			expect(betaRan()).toBe(false);

			// @alpha's turn ends: the login passes to @beta and its command runs.
			await harness.until(() => leases.holder === sessionIdOf(harness, "beta"), "@beta to hold the login");
			await harness.until(betaRan, "@beta's command to run");
		},
	);
});
