import { describe, expect, it } from "vitest";
import {
	type SubagentChildFactory,
	SubagentDispatcher,
	type SubagentDispatcherOptions,
	type SubagentSnapshot,
	SubagentTypeRegistry,
} from "../src/index.js";
import { request, snapshot, type TestProfile, typeDefinition } from "./support/builders.js";
import { TestChild } from "./support/test-child.js";
import { waitUntil } from "./support/wait.js";

function createStandbyFixture(
	options: Partial<Pick<SubagentDispatcherOptions<TestProfile>, "maxConcurrent" | "recovery">> = {},
) {
	const children: TestChild[] = [];
	const reopened: string[] = [];
	const turnEnds: SubagentSnapshot[] = [];
	const terminals: SubagentSnapshot[] = [];
	const backgroundSettlements: SubagentSnapshot[] = [];
	let nextId = 0;
	const factory: SubagentChildFactory<TestProfile> = {
		async create() {
			nextId += 1;
			const child = new TestChild(`child-${nextId}`);
			children.push(child);
			return child;
		},
		async reopen(previous) {
			reopened.push(previous.id);
			const child = new TestChild(previous.id);
			children.push(child);
			return child;
		},
	};
	const dispatcher = new SubagentDispatcher<TestProfile>({
		factory,
		typeRegistry: new SubagentTypeRegistry<TestProfile>()
			.register(typeDefinition("explorer"))
			.register(typeDefinition("workflow")),
		parentSessionId: "root-session",
		maxConcurrent: options.maxConcurrent,
		recovery: options.recovery,
		turnEnd: "standby",
		idGenerator: { next: () => `reservation-${nextId + 1}` },
		onTerminal: (terminal) => terminals.push(terminal),
		onTurnEnded: (ended) => turnEnds.push(ended),
		onBackgroundSettled: (settled) => backgroundSettlements.push(settled),
	});
	const childOf = (target: string): TestChild => {
		const id = dispatcher.get(target)?.id;
		const child = [...children].reverse().find((candidate) => candidate.sessionId === id);
		if (!child) throw new Error(`No child for ${target}`);
		return child;
	};
	return { dispatcher, children, reopened, turnEnds, terminals, backgroundSettlements, childOf };
}

async function finishTurn(fixture: ReturnType<typeof createStandbyFixture>, target: string, text: string) {
	await waitUntil(() => fixture.dispatcher.get(target)?.status === "running");
	fixture.childOf(target).complete(text);
	await waitUntil(() => fixture.dispatcher.get(target)?.status === "standby");
}

describe("SubagentDispatcher standby children", () => {
	it("leaves a child on standby after its turn, frees its slot and runs no model until woken", async () => {
		const fixture = createStandbyFixture({ maxConcurrent: 1 });
		fixture.dispatcher.spawnMany([request("first"), request("second")]);

		await finishTurn(fixture, "first", "first report");

		expect(fixture.dispatcher.get("first")).toMatchObject({ status: "standby", finalText: "first report" });
		expect(fixture.turnEnds.map(({ taskName, status }) => [taskName, status])).toEqual([["first", "standby"]]);
		expect(fixture.terminals).toEqual([]);
		await waitUntil(() => fixture.dispatcher.get("second")?.status === "running");
		expect(fixture.childOf("first").prompts).toHaveLength(1);
	});

	it("wakes a standby child in the same session with the prompt and its context", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("worker"));
		await finishTurn(fixture, "worker", "done");

		const woken = await fixture.dispatcher.wake("worker", {
			text: "answer the question",
			context: [{ type: "board-post", text: "@worker why?" }],
		});

		expect(woken).toMatchObject({ status: "running", task: "answer the question" });
		const child = fixture.childOf("worker");
		expect(fixture.children).toHaveLength(1);
		expect(child.prompts.at(-1)).toBe("answer the question");
		expect(child.promptContexts.at(-1)).toEqual([{ type: "board-post", text: "@worker why?" }]);
	});

	it("queues a wake while every slot is busy and starts it when a slot frees", async () => {
		const fixture = createStandbyFixture({ maxConcurrent: 1 });
		await fixture.dispatcher.spawn(request("first"));
		await finishTurn(fixture, "first", "done");
		await fixture.dispatcher.spawn(request("second"));

		const queued = await fixture.dispatcher.wake("first", { text: "one" });
		await fixture.dispatcher.wake("first", { text: "two" });

		expect(queued.status).toBe("queued");
		expect(fixture.childOf("first").prompts).toHaveLength(1);
		await finishTurn(fixture, "second", "second done");
		await waitUntil(() => fixture.dispatcher.get("first")?.status === "running");
		expect(fixture.childOf("first").prompts.at(-1)).toBe("one\n\ntwo");
	});

	it("reopens a released session before prompting the woken child", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("worker"));
		await finishTurn(fixture, "worker", "done");
		const original = fixture.childOf("worker");

		expect(await fixture.dispatcher.releaseIdleHandle("worker")).toBe(true);
		expect(original.disposeCalls).toBe(1);
		await fixture.dispatcher.wake("worker", { text: "continue" });

		expect(fixture.reopened).toEqual([original.sessionId]);
		expect(fixture.childOf("worker")).not.toBe(original);
		expect(fixture.childOf("worker").prompts).toEqual(["continue"]);
	});

	it("does not release the session of a child that is working", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("worker"));

		expect(await fixture.dispatcher.releaseIdleHandle("worker")).toBe(false);
		expect(fixture.childOf("worker").disposeCalls).toBe(0);
	});

	it("suspends a working child to standby, ends its processes and keeps its session", async () => {
		const fixture = createStandbyFixture({ maxConcurrent: 1 });
		fixture.dispatcher.spawnMany([request("worker"), request("next")]);
		await waitUntil(() => fixture.dispatcher.get("worker")?.status === "running");
		const child = fixture.childOf("worker");
		child.wait = { kind: "background-command", label: "npm run watch", since: 1 };

		const suspended = await fixture.dispatcher.suspend("worker");

		expect(suspended).toMatchObject({ status: "standby", unfinishedTurn: true });
		expect(suspended.standbyReason).toBeUndefined();
		expect(child.stopProcessesCalls).toBe(1);
		expect(child.isStreaming()).toBe(false);
		expect(child.disposeCalls).toBe(0);
		expect(fixture.terminals).toEqual([]);
		await waitUntil(() => fixture.dispatcher.get("next")?.status === "running");

		await fixture.dispatcher.suspend("next");
		const resumed = await fixture.dispatcher.wake("worker", { text: "carry on" });
		expect(resumed).toMatchObject({ status: "running" });
		expect(resumed.unfinishedTurn).toBeUndefined();
		expect(fixture.childOf("worker")).toBe(child);
	});

	it("suspends a standby child that waits on background work by ending its processes", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("worker"));
		await waitUntil(() => fixture.dispatcher.get("worker")?.status === "running");
		const child = fixture.childOf("worker");
		child.wait = { kind: "background-command", label: "long build", since: 1 };
		child.complete("started the build");
		await waitUntil(() => fixture.dispatcher.get("worker")?.standbyReason !== undefined);

		const suspended = await fixture.dispatcher.suspend("worker");

		expect(child.stopProcessesCalls).toBe(1);
		expect(suspended).toMatchObject({ status: "standby", unfinishedTurn: true });
		expect(suspended.standbyReason).toBeUndefined();
		expect(child.disposeCalls).toBe(0);
		expect(child.prompts).toHaveLength(1);
	});

	it("suspends an idle standby child without touching its processes", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("worker"));
		await finishTurn(fixture, "worker", "done");

		const suspended = await fixture.dispatcher.suspend("worker");

		expect(fixture.childOf("worker").stopProcessesCalls).toBe(0);
		expect(suspended.unfinishedTurn).toBeUndefined();
	});

	it("keeps a suspended child that never started from starting until it is woken", async () => {
		const fixture = createStandbyFixture({ maxConcurrent: 1 });
		fixture.dispatcher.spawnMany([request("first"), request("waiting")]);

		await fixture.dispatcher.suspend("waiting");
		await finishTurn(fixture, "first", "done");

		expect(fixture.dispatcher.get("waiting")).toMatchObject({ status: "standby", unfinishedTurn: true });
		expect(fixture.children).toHaveLength(1);
		await fixture.dispatcher.wake("waiting", { text: "go ahead" });
		await waitUntil(() => fixture.dispatcher.get("waiting")?.status === "running");
		expect(fixture.childOf("waiting").prompts[0]).toContain("work on waiting");
		expect(fixture.childOf("waiting").prompts[0]).toMatch(/go ahead$/);
	});

	it("retires a standby child only through interrupt", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("worker"));
		await finishTurn(fixture, "worker", "done");

		expect(fixture.dispatcher.interrupt("worker")).toMatchObject({ status: "interrupted" });
		expect(fixture.terminals.map(({ taskName }) => taskName)).toEqual(["worker"]);
		await expect(fixture.dispatcher.wake("worker", { text: "again" })).rejects.toThrow(/not on standby/);
	});

	it("keeps standby children when a workflow batch clears finished peers of the same type", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("resting", "workflow"));
		await finishTurn(fixture, "resting", "done");

		fixture.dispatcher.spawnMany([request("fresh", "workflow")]);

		expect(fixture.dispatcher.get("resting")).toMatchObject({ status: "standby" });
		expect(fixture.dispatcher.clearFinished()).toBe(0);
		expect(fixture.dispatcher.get("resting")).toBeDefined();
	});

	it("leaves a child whose turn failed on standby with the error", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("worker"));
		await waitUntil(() => fixture.dispatcher.get("worker")?.status === "running");

		fixture.childOf("worker").failTurn(new Error("stream dropped"));

		await waitUntil(() => fixture.dispatcher.get("worker")?.status === "standby");
		expect(fixture.dispatcher.get("worker")?.errorMessage).toBe("stream dropped");
		expect(fixture.turnEnds.at(-1)).toMatchObject({ taskName: "worker", errorMessage: "stream dropped" });
	});

	it("reports what a standby child waits for and tells the owner when its background work settles", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("worker"));
		await waitUntil(() => fixture.dispatcher.get("worker")?.status === "running");
		const child = fixture.childOf("worker");
		child.wait = { kind: "background-command", label: "codex exec", since: 5 };

		child.complete("started codex");
		await waitUntil(() => fixture.dispatcher.get("worker")?.status === "standby");
		expect(fixture.dispatcher.get("worker")?.standbyReason).toEqual({
			kind: "background-command",
			label: "codex exec",
			since: 5,
		});

		child.settleBackground();

		expect(fixture.dispatcher.get("worker")).toMatchObject({ status: "standby" });
		expect(fixture.dispatcher.get("worker")?.standbyReason).toBeUndefined();
		expect(fixture.backgroundSettlements.map(({ taskName }) => taskName)).toEqual(["worker"]);
		expect(child.prompts).toHaveLength(1);
	});

	it("steers text into a running child", async () => {
		const fixture = createStandbyFixture();
		await fixture.dispatcher.spawn(request("worker"));
		await waitUntil(() => fixture.dispatcher.get("worker")?.status === "running");

		await fixture.dispatcher.steer("worker", "also check the tests");

		expect(fixture.childOf("worker").steers).toEqual(["also check the tests"]);
		await finishTurn(fixture, "worker", "done");
		await expect(fixture.dispatcher.steer("worker", "late")).rejects.toThrow(/no running turn/);
	});
});

describe("SubagentDispatcher standby recovery", () => {
	it("restores children active at restart on standby, marked unfinished, and reopens them on wake", async () => {
		const fixture = createStandbyFixture({ recovery: "standby" });
		const restored = fixture.dispatcher.restore({
			agents: [
				snapshot("child-a", "running", { taskName: "alpha", sessionFile: ".subagents/child-a.conversation.jsonl" }),
				snapshot("child-b", "standby", { taskName: "beta", sessionFile: ".subagents/child-b.conversation.jsonl" }),
				snapshot("child-c", "queued", { taskName: "gamma" }),
				snapshot("child-d", "completed", {
					taskName: "delta",
					sessionFile: ".subagents/child-d.conversation.jsonl",
				}),
			],
			delivered: [],
		});

		expect(restored.map(({ id, status, unfinishedTurn }) => [id, status, unfinishedTurn])).toEqual([
			["child-a", "standby", true],
			["child-b", "standby", undefined],
			["child-c", "standby", true],
			["child-d", "completed", undefined],
		]);
		expect(fixture.children).toHaveLength(0);

		await fixture.dispatcher.wake("alpha", { text: "finish what you were doing" });
		expect(fixture.reopened).toEqual(["child-a"]);
		expect(fixture.childOf("alpha").prompts).toEqual(["finish what you were doing"]);

		await fixture.dispatcher.wake("gamma", { text: "start now" });
		await waitUntil(() => fixture.dispatcher.get("gamma")?.status === "running");
		expect(fixture.childOf("gamma").prompts[0]).toContain("work on gamma");
	});
});
