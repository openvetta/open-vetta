import { access, readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	CODING_AGENT_SWARM_BOARD_PAGE,
	CODING_AGENT_SWARM_DIRECT_MESSAGE,
	CODING_AGENT_SWARM_END,
	CODING_AGENT_SWARM_READ_EARLIER,
	CODING_AGENT_SWARM_READ_VIEW,
	CODING_AGENT_SWARM_RESUME_AFTER_RESTART,
	type CodingAgentSwarmView,
} from "../../../src/composition/swarm/swarm-session-extension-contract.js";
import { CODING_AGENT_WORK_STOP_ALL } from "../../../src/execution/background/background-work-session-extension-contract.js";
import {
	assistantTurns,
	contextText,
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

const LONG = 60_000;

/** The coordinator spawns the given general workers once, then waits; workers follow `worker`. */
function swarmScript(names: readonly string[], worker: (call: ModelCall, name: string) => ScriptedTurn) {
	return (call: ModelCall): ScriptedTurn => {
		if (call.speaker.kind === "worker") return worker(call, call.speaker.name);
		if (lastMessage(call.context)?.role === "toolResult" || contextText(call.context).includes("Spawned @")) {
			return { text: "Waiting for the workers." };
		}
		return {
			toolCalls: [
				{
					id: "spawn",
					name: "swarm_spawn",
					arguments: {
						goal: "Ship it",
						workers: names.map((name) => ({ name, kind: "general", brief: `Brief for ${name}.` })),
					},
				},
			],
		};
	};
}

/** Writes its file on the first turn, then takes far longer than any test on the next. */
function writeThenStall(call: ModelCall, name: string): ScriptedTurn {
	const turns = assistantTurns(call.context);
	if (turns === 0) {
		return { toolCalls: [{ id: `w-${name}`, name: "write", arguments: { path: `${name}.txt`, content: name } }] };
	}
	if (lastMessage(call.context)?.role === "toolResult" && turns === 1) return { text: "still going", delayMs: LONG };
	return { text: `${name} replied` };
}

function member(harness: SwarmHarness, name: string) {
	return harness.latestView()?.members.find((entry) => entry.name === name);
}

async function readView(harness: SwarmHarness): Promise<CodingAgentSwarmView | null> {
	return await harness.session.invokeExtension(CODING_AGENT_SWARM_READ_VIEW, undefined);
}

async function findFile(root: string, name: string): Promise<boolean> {
	const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
	return entries.some((entry) => entry.isFile() && entry.name === name);
}

describe("the coordinator while workers live", () => {
	it("refuses a write in the same turn that spawned the first worker", { timeout: 30_000 }, async () => {
		let spawned = false;
		const harness = await createSwarmHarness({
			script: (call) => {
				if (call.speaker.kind === "worker") return { text: "done" };
				if (spawned) return { text: "ok" };
				spawned = true;
				// One assistant message: the gate must already hold for the second call.
				return {
					toolCalls: [
						{
							id: "spawn",
							name: "swarm_spawn",
							arguments: {
								goal: "Ship it",
								workers: [{ name: "alpha", kind: "readonly", brief: "Look around." }],
							},
						},
						{ id: "write", name: "write", arguments: { path: "coordinator.txt", content: "no" } },
					],
				};
			},
		});
		harnesses.push(harness);
		await harness.session.prompt("Go.");
		const results = harness.session.readMessages().filter((message) => message.role === "toolResult");
		const spawn = results.find((message) => message.role === "toolResult" && message.toolName === "swarm_spawn");
		const write = results.find((message) => message.role === "toolResult" && message.toolName === "write");
		expect(spawn?.role === "toolResult" && spawn.isError).toBe(false);
		expect(write?.role === "toolResult" && write.isError).toBe(true);
		expect(JSON.stringify(write?.content)).toMatch(/swarm|coordinator/i);
		await expect(access(join(harness.workspace, "coordinator.txt"))).rejects.toThrow();
	});
});

describe("user actions on a running swarm", () => {
	it("stop pauses the swarm and keeps the work; the next message resumes it", { timeout: 30_000 }, async () => {
		const harness = await createSwarmHarness({ script: swarmScript(["alpha"], writeThenStall) });
		harnesses.push(harness);
		await harness.session.prompt("Go.");
		await harness.until(
			() => harness.calls.some(({ speaker, context }) => speaker.kind === "worker" && assistantTurns(context) === 1),
			"the worker to stall mid-turn",
		);

		await harness.session.invokeExtension(CODING_AGENT_WORK_STOP_ALL, undefined);
		await harness.until(() => harness.latestView()?.phase.kind === "paused", "the pause");
		expect(harness.latestView()?.phase).toMatchObject({ kind: "paused", reason: "user-stop" });
		expect(member(harness, "alpha")?.state).toEqual({ kind: "paused", unfinishedTurn: true });
		// Nothing retired, nothing discarded: the copy still holds the file, and the view counts it.
		expect(await findFile(join(harness.root, "copies"), "alpha.txt")).toBe(true);
		await harness.until(() => member(harness, "alpha")?.unlandedFileCount === 1, "the copy to be measured");

		await harness.session.prompt("Carry on with something else.");
		await harness.until(() => harness.latestView()?.phase.kind === "running", "the resume");
		expect(member(harness, "alpha")?.state.kind).not.toBe("retired");
	});

	it("asks about the changes a stopped turn wrote when the user ends the swarm", { timeout: 30_000 }, async () => {
		const harness = await createSwarmHarness({ script: swarmScript(["alpha"], writeThenStall) });
		harnesses.push(harness);
		await harness.session.prompt("Go.");
		await harness.until(
			() => harness.calls.some(({ speaker, context }) => speaker.kind === "worker" && assistantTurns(context) === 1),
			"the worker to stall mid-turn",
		);
		await harness.session.invokeExtension(CODING_AGENT_WORK_STOP_ALL, undefined);
		await harness.until(() => harness.latestView()?.phase.kind === "paused", "the pause");

		// Not retired with its copy: the user decides what happens to the file.
		expect(await harness.session.invokeExtension(CODING_AGENT_SWARM_END, {})).toEqual({
			ok: false,
			error: "needs-user-choice",
			workers: ["alpha"],
		});
		expect(await findFile(join(harness.root, "copies"), "alpha.txt")).toBe(true);
	});

	it(
		"stays paused through a coordinator turn the user did not start; only the user's message resumes it",
		{ timeout: 30_000 },
		async () => {
			const harness = await createSwarmHarness({ script: swarmScript(["alpha"], writeThenStall) });
			harnesses.push(harness);
			await harness.session.prompt("Go.");
			await harness.until(
				() =>
					harness.calls.some(({ speaker, context }) => speaker.kind === "worker" && assistantTurns(context) === 1),
				"the worker to stall mid-turn",
			);
			await harness.session.invokeExtension(CODING_AGENT_WORK_STOP_ALL, undefined);
			await harness.until(() => harness.latestView()?.phase.kind === "paused", "the pause");
			await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to stop");

			// Something other than the user (a delivery, a background command's notice) starts a coordinator turn.
			const callsBefore = harness.calls.length;
			await harness.session.deliverContext(
				[
					{
						type: "test-notice",
						content: [{ type: "text", text: "A notice arrived." }],
						modelVisible: true,
					},
				],
				"triggerTurn",
			);
			await harness.until(
				() => harness.calls.slice(callsBefore).some(({ speaker }) => speaker.kind === "coordinator"),
				"the coordinator turn",
			);
			await harness.until(() => !harness.session.readState().isStreaming, "the coordinator turn to end");
			expect((await readView(harness))?.phase).toMatchObject({ kind: "paused", reason: "user-stop" });
			expect(harness.calls.slice(callsBefore).some(({ speaker }) => speaker.kind === "worker")).toBe(false);

			await harness.session.prompt("Carry on.");
			await harness.until(() => harness.latestView()?.phase.kind === "running", "the resume");
		},
	);

	it("picks the workers' unfinished turns back up when the user continues a pause", { timeout: 30_000 }, async () => {
		const harness = await createSwarmHarness({ script: swarmScript(["alpha"], writeThenStall) });
		harnesses.push(harness);
		await harness.session.prompt("Go.");
		await harness.until(
			() =>
				harness.calls.some(({ speaker, context }) => speaker.kind === "worker" && assistantTurns(context) === 1) &&
				!harness.session.readState().isStreaming,
			"the worker to be busy while the coordinator rests",
		);
		await harness.session.invokeExtension(CODING_AGENT_WORK_STOP_ALL, undefined);
		await harness.until(() => harness.latestView()?.phase.kind === "paused", "the pause");

		const callsBefore = harness.calls.length;
		expect(
			await harness.session.invokeExtension(CODING_AGENT_SWARM_RESUME_AFTER_RESTART, { decision: "continue" }),
		).toEqual({ ok: true });
		await harness.until(
			() => harness.calls.slice(callsBefore).some(({ speaker }) => speaker.kind === "worker"),
			"the worker to resume",
		);
		// The work left from before the pause gets finished, and the coordinator hears about it.
		await harness.until(
			() =>
				member(harness, "alpha")?.state.kind === "idle" &&
				member(harness, "alpha")?.unlandedFileCount === 1 &&
				harness.calls.slice(callsBefore).some(({ speaker }) => speaker.kind === "coordinator") &&
				!harness.session.readState().isStreaming,
			"the worker to finish and the coordinator to hear of it",
		);
		expect((await readView(harness))?.phase.kind).toBe("running");
	});

	it(
		"reopens a session from its records with the swarm paused until the user continues",
		{ timeout: 30_000 },
		async () => {
			const harness = await createSwarmHarness({ script: swarmScript(["alpha"], writeThenStall) });
			harnesses.push(harness);
			await harness.session.prompt("Go.");
			await harness.until(
				() =>
					harness.calls.some(({ speaker, context }) => speaker.kind === "worker" && assistantTurns(context) === 1),
				"the worker to stall mid-turn",
			);
			const before = await readView(harness);

			await harness.reopen();
			const restored = await readView(harness);
			expect(restored?.swarmId).toBe(before?.swarmId);
			expect(restored?.lastPostSeq).toBe(before?.lastPostSeq);
			expect(restored?.phase).toMatchObject({ kind: "paused", reason: "app-restart" });
			expect(restored?.members.map(({ name, state }) => [name, state])).toEqual([
				["alpha", { kind: "paused", unfinishedTurn: true }],
			]);
			// The file written before the restart counts as unlanded, though the turn that wrote it never ended.
			await harness.until(() => member(harness, "alpha")?.unlandedFileCount === 1, "the copy to be measured");
			expect(member(harness, "alpha")?.unlandedChanges).toBe(true);

			const callsBefore = harness.calls.length;
			expect(
				await harness.session.invokeExtension(CODING_AGENT_SWARM_RESUME_AFTER_RESTART, { decision: "continue" }),
			).toEqual({ ok: true });
			// The worker's unfinished turn is picked back up in its reopened session.
			await harness.until(
				() => harness.calls.slice(callsBefore).some(({ speaker }) => speaker.kind === "worker"),
				"the worker to resume",
			);
			const resumed = harness.calls.slice(callsBefore).find(({ speaker }) => speaker.kind === "worker");
			expect(contextText(resumed?.context ?? { messages: [] })).toContain("Brief for alpha.");
		},
	);
});

describe("a direct message from the user to a worker", () => {
	it("wakes a worker on standby with the user's words", { timeout: 30_000 }, async () => {
		const harness = await createSwarmHarness({
			script: swarmScript(["alpha"], (call, name) =>
				contextText(call.context).includes("CHECK-THE-TESTS") ? { text: "checked" } : { text: `${name} idle` },
			),
		});
		harnesses.push(harness);
		await harness.session.prompt("Go.");
		await harness.until(() => member(harness, "alpha")?.state.kind === "idle", "the worker to stand by");

		expect(
			await harness.session.invokeExtension(CODING_AGENT_SWARM_DIRECT_MESSAGE, {
				worker: "alpha",
				text: "CHECK-THE-TESTS",
			}),
		).toEqual({ ok: true });
		await harness.until(
			() =>
				harness.calls.some(
					({ speaker, context }) => speaker.kind === "worker" && contextText(context).includes("CHECK-THE-TESTS"),
				),
			"the worker to hear it",
		);
		// The coordinator learns of it on the board.
		await harness.until(() => harness.posts.some((post) => post.source === "user-directive"), "the directive post");
	});

	it("steers a working worker into its current turn", { timeout: 30_000 }, async () => {
		let steered = false;
		const harness = await createSwarmHarness({
			script: swarmScript(["alpha"], (call) => {
				const text = contextText(call.context);
				if (text.includes("STEER-NOW")) {
					steered = true;
					return { text: "steered" };
				}
				if (assistantTurns(call.context) === 0) {
					return {
						toolCalls: [{ id: "slow", name: "bash", arguments: { command: "sleep 1" } }],
					};
				}
				return { text: "finished without hearing" };
			}),
		});
		harnesses.push(harness);
		await harness.session.prompt("Go.");
		await harness.until(() => member(harness, "alpha")?.state.kind === "working", "the worker to start");
		await harness.until(
			() => harness.calls.some(({ speaker }) => speaker.kind === "worker"),
			"the worker's first model call",
		);
		expect(
			await harness.session.invokeExtension(CODING_AGENT_SWARM_DIRECT_MESSAGE, {
				worker: "alpha",
				text: "STEER-NOW",
			}),
		).toEqual({ ok: true });
		await harness.until(() => steered, "the steer to reach the worker's turn");
		// One turn took it in: the worker did not need a second wake for it.
		const workerCalls = harness.calls.filter(({ speaker }) => speaker.kind === "worker");
		expect(workerCalls.filter(({ context }) => assistantTurns(context) === 0)).toHaveLength(1);
	});

	it("is refused while the swarm is paused", { timeout: 30_000 }, async () => {
		const harness = await createSwarmHarness({ script: swarmScript(["alpha"], writeThenStall) });
		harnesses.push(harness);
		await harness.session.prompt("Go.");
		await harness.until(() => member(harness, "alpha") !== undefined, "the worker");
		await harness.session.invokeExtension(CODING_AGENT_WORK_STOP_ALL, undefined);
		await harness.until(() => harness.latestView()?.phase.kind === "paused", "the pause");

		const result = await harness.session.invokeExtension(CODING_AGENT_SWARM_DIRECT_MESSAGE, {
			worker: "alpha",
			text: "hello",
		});
		expect(result.ok).toBe(false);
		expect(result.ok ? "" : result.error).toMatch(/paused/);
	});
});

describe("an ended swarm", () => {
	/** The coordinator spawns one read-only worker for each of the user's prompts, named in turn, and nothing else. */
	function oneWorkerPerPrompt(names: readonly string[]) {
		let spawned = 0;
		return (call: ModelCall): ScriptedTurn => {
			if (call.speaker.kind === "worker") return { text: `${call.speaker.name} idle` };
			const last = lastMessage(call.context);
			const prompted = last?.role === "user" && JSON.stringify(last.content).includes("PROMPT");
			const name = names[spawned];
			if (!prompted || !name) return { text: "Waiting." };
			spawned++;
			return {
				toolCalls: [
					{
						id: `spawn-${name}`,
						name: "swarm_spawn",
						arguments: { goal: "Ship it", workers: [{ name, kind: "readonly", brief: `Brief for ${name}.` }] },
					},
				],
			};
		};
	}

	it("stays readable as a final view, also after the session is reopened", { timeout: 30_000 }, async () => {
		const harness = await createSwarmHarness({ script: oneWorkerPerPrompt(["alpha"]) });
		harnesses.push(harness);
		await harness.session.prompt("PROMPT go.");
		await harness.until(() => member(harness, "alpha")?.state.kind === "idle", "the worker to stand by");
		expect(await harness.session.invokeExtension(CODING_AGENT_SWARM_END, {})).toEqual({ ok: true });
		await harness.until(() => harness.swarmEnded(), "the swarm to end");

		const ended = await readView(harness);
		expect(ended?.phase.kind).toBe("ended");
		expect(ended?.members.map(({ name, state }) => [name, state.kind])).toEqual([["alpha", "retired"]]);

		await harness.reopen();
		const reopened = await readView(harness);
		expect(reopened?.phase.kind).toBe("ended");
		expect(reopened?.swarmId).toBe(ended?.swarmId);
		const board = await harness.session.invokeExtension(CODING_AGENT_SWARM_BOARD_PAGE, {});
		expect(board.posts.length).toBe(reopened?.lastPostSeq);
	});

	it("lists the swarms before the current one and reads each back whole", { timeout: 30_000 }, async () => {
		const harness = await createSwarmHarness({ script: oneWorkerPerPrompt(["alpha", "beta"]) });
		harnesses.push(harness);
		await harness.session.prompt("PROMPT go.");
		await harness.until(() => member(harness, "alpha")?.state.kind === "idle", "the first worker to stand by");
		const first = await readView(harness);
		await harness.session.invokeExtension(CODING_AGENT_SWARM_END, {});
		await harness.until(() => harness.swarmEnded(), "the first swarm to end");
		await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");

		await harness.session.prompt("PROMPT again.");
		await harness.until(() => member(harness, "beta")?.state.kind === "idle", "the second worker to stand by");
		const second = await readView(harness);
		expect(second?.swarmId).not.toBe(first?.swarmId);
		expect(second?.members.map(({ name }) => name)).toEqual(["beta"]);
		expect(second?.earlierSwarms.map(({ swarmId }) => swarmId)).toEqual([first?.swarmId]);
		expect(second?.earlierSwarms[0]).toMatchObject({
			startedAt: first?.startedAt,
			goal: first?.goal,
			tasks: first?.tasks,
			workerCount: 1,
		});

		const record = await harness.session.invokeExtension(CODING_AGENT_SWARM_READ_EARLIER, {
			swarmId: first?.swarmId ?? "",
		});
		expect(record?.view.phase.kind).toBe("ended");
		expect(record?.view.members.map(({ name }) => name)).toEqual(["alpha"]);
		expect(record?.posts.length).toBeGreaterThan(0);

		// An earlier swarm survives a reopen: its records are in the conversation.
		await harness.reopen();
		const reopened = await readView(harness);
		expect(reopened?.earlierSwarms.map(({ swarmId }) => swarmId)).toEqual([first?.swarmId]);
	});
});
