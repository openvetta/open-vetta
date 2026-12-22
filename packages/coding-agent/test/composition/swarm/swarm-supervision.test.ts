import { LONG_COMMAND_REMINDER_MS, type Post } from "@vetta/runtime-swarm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	assistantTurns,
	contextText,
	createSwarmHarness,
	type Script,
	SWARM,
	type SwarmHarness,
} from "./swarm-harness.js";

/**
 * The swarm's own supervision on a fake clock: only `Date` and the interval timer the stuck check
 * runs on are faked, so model streams, tools and file writes keep real time.
 */
const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	vi.useRealTimers();
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

const SUPERVISE_EVERY_MS = 60_000;

function useFakeClock(): void {
	vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
}

/** Moves the fake clock forward one stuck-check tick at a time, letting each tick's work settle. */
async function advanceClock(harness: SwarmHarness, ms: number): Promise<void> {
	for (let elapsed = 0; elapsed < ms; elapsed += SUPERVISE_EVERY_MS) {
		vi.advanceTimersByTime(SUPERVISE_EVERY_MS);
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");
}

function notices(posts: readonly Post[], kind: string): readonly Post[] {
	return posts.filter((post) => post.source === "system" && post.notice.kind === kind);
}

/** The coordinator spawns @alpha once, then only acknowledges what reaches it. */
function spawnAlphaOnce(worker: Script): Script {
	let spawned = false;
	return (call) => {
		if (call.speaker.kind === "worker") return worker(call);
		if (spawned) return { text: "Noted." };
		spawned = true;
		return {
			toolCalls: [
				{
					id: "spawn",
					name: "swarm_spawn",
					arguments: {
						goal: "Ship it",
						workers: [{ name: "alpha", kind: "general", brief: "Do the alpha work." }],
					},
				},
			],
		};
	};
}

describe("a swarm's stuck check", () => {
	it(
		"wakes the coordinator once when everyone is idle, and not again on later ticks",
		{ timeout: 30_000 },
		async () => {
			useFakeClock();
			const harness = await createSwarmHarness({ script: spawnAlphaOnce(() => ({ text: "DONE-alpha" })) });
			harnesses.push(harness);

			await harness.session.prompt("Start the work.");
			await harness.until(() => notices(harness.posts, "all-idle").length === 1, "the all-idle notice");
			await harness.until(
				() =>
					harness.calls.some(
						(call) =>
							call.speaker.kind === "coordinator" &&
							contextText(call.context).includes("Every worker is idle and nothing is waiting to be delivered"),
					),
				"the coordinator to be woken with the notice",
			);
			await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");
			const callsAfterNotice = harness.calls.length;

			await advanceClock(harness, 10 * SUPERVISE_EVERY_MS);

			expect(notices(harness.posts, "all-idle")).toHaveLength(1);
			expect(harness.calls.length).toBe(callsAfterNotice);
		},
	);

	it(
		"tells the coordinator once about a background command past 30 minutes, without waking it",
		{ timeout: 30_000 },
		async () => {
			useFakeClock();
			const harness = await createSwarmHarness({
				script: spawnAlphaOnce(({ context }) =>
					assistantTurns(context) === 0
						? {
								toolCalls: [
									{
										id: "long",
										name: "bash",
										arguments: { command: "sleep 120", run_in_background: true },
									},
								],
							}
						: { text: "Started the long build; waiting for it." },
				),
			});
			harnesses.push(harness);

			await harness.session.prompt("Start the long build.");
			await harness.until(
				() => harness.latestView()?.members.find(({ name }) => name === "alpha")?.state.kind === "waiting",
				"@alpha to wait on its command",
			);
			await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");
			const callsBefore = harness.calls.length;

			await advanceClock(harness, LONG_COMMAND_REMINDER_MS - 2 * SUPERVISE_EVERY_MS);
			expect(notices(harness.posts, "long-command")).toHaveLength(0);

			await advanceClock(harness, 3 * SUPERVISE_EVERY_MS);
			await harness.until(() => notices(harness.posts, "long-command").length === 1, "the long-command notice");

			await advanceClock(harness, LONG_COMMAND_REMINDER_MS);
			expect(notices(harness.posts, "long-command")).toHaveLength(1);
			expect(harness.calls.length).toBe(callsBefore);
			expect(harness.latestView()?.members.find(({ name }) => name === "alpha")?.state.kind).toBe("waiting");
		},
	);
});

describe("a swarm's spend limit", () => {
	it("pauses the swarm once its spend crosses the line, stopping the coordinator", { timeout: 30_000 }, async () => {
		const harness = await createSwarmHarness({
			swarm: { ...SWARM, costPauseLimit: 0.5 },
			script: spawnAlphaOnce(({ context }) =>
				assistantTurns(context) === 0
					? { toolCalls: [{ id: "look", name: "read", arguments: { path: "README.md" } }], costTotal: 0.75 }
					: { text: "DONE-alpha" },
			),
		});
		harnesses.push(harness);

		await harness.session.prompt("Start the work.");
		await harness.until(() => harness.latestView()?.phase.kind === "paused", "the swarm to pause");

		const view = harness.latestView();
		expect(view?.phase).toMatchObject({ kind: "paused", reason: "cost-limit" });
		expect(view?.costTotal).toBeGreaterThanOrEqual(0.5);
		expect(view?.members.find(({ name }) => name === "alpha")?.state.kind).toBe("paused");
	});
});
