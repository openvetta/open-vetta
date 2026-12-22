import {
	CODING_AGENT_SWARM_BOARD_PAGE,
	CODING_AGENT_SWARM_DIRECT_MESSAGE,
	CODING_AGENT_SWARM_READ_EARLIER,
	CODING_AGENT_SWARM_READ_VIEW,
	CODING_AGENT_SWARM_RESTORE_DISCARD,
	CODING_AGENT_SWARM_RESUME_AFTER_RESTART,
	CODING_AGENT_SWARM_UNDO_LANDING,
	type CodingAgentSwarmView,
	readCodingAgentSwarmViewObservation,
} from "@vetta/coding-agent/session-extensions";
import type { SessionEvent } from "@vetta/runtime-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SWARM_IPC_CHANNELS } from "../../shared/swarm-ipc.js";
import { readSwarmViewReplay, registerSessionSwarmIpc } from "./session-swarm.js";

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...args: unknown[]) => unknown>() }));

vi.mock("electron", () => ({
	ipcMain: {
		handle: (channel: string, handler: (...args: unknown[]) => unknown) => ipc.handlers.set(channel, handler),
		removeHandler: (channel: string) => ipc.handlers.delete(channel),
	},
}));

const VIEW: CodingAgentSwarmView = {
	swarmId: "swarm-1",
	originToolCallId: "spawn-1",
	goal: null,
	tasks: [],
	startedAt: 1_000,
	phase: { kind: "running" },
	coordinator: { kind: "idle" },
	members: [],
	costTotal: 0,
	costPauseLimit: null,
	mayExcludeExternalCost: false,
	unlandedFileCount: 0,
	lastPostSeq: 3,
	landings: [],
	earlierSwarms: [],
};

function fakeRuntime(options: { swarm: boolean; view?: CodingAgentSwarmView | null }) {
	const calls: { id: string; input: unknown }[] = [];
	return {
		calls,
		hasSessionExtension: vi.fn(() => options.swarm),
		invokeSessionExtension: vi.fn(async (_sessionId: string, token: { id: string }, input: unknown) => {
			calls.push({ id: token.id, input });
			if (token.id === CODING_AGENT_SWARM_READ_VIEW.id) return options.view ?? null;
			return { ok: true };
		}),
	};
}

function call(channel: string, ...args: unknown[]): unknown {
	const handler = ipc.handlers.get(channel);
	if (!handler) throw new Error(`no handler for ${channel}`);
	return handler({}, ...args);
}

describe("swarm session IPC", () => {
	beforeEach(() => ipc.handlers.clear());

	it("forwards a checked board query and drops fields it does not know", async () => {
		const runtime = fakeRuntime({ swarm: true });
		registerSessionSwarmIpc(() => runtime as never);
		await call(SWARM_IPC_CHANNELS.BOARD_PAGE, "s1", { afterSeq: 4, limit: 100, extra: "x" });
		expect(runtime.calls).toEqual([{ id: CODING_AGENT_SWARM_BOARD_PAGE.id, input: { afterSeq: 4, limit: 100 } }]);
	});

	it.each([
		["not an object", "nope"],
		["a negative seq", { afterSeq: -1 }],
		["a fractional seq", { beforeSeq: 1.5 }],
		["a limit above the board maximum", { limit: 101 }],
		["an empty search", { query: "" }],
	])("rejects a board query with %s", (_label, query) => {
		const runtime = fakeRuntime({ swarm: true });
		registerSessionSwarmIpc(() => runtime as never);
		expect(() => call(SWARM_IPC_CHANNELS.BOARD_PAGE, "s1", query)).toThrow(/Invalid swarm request/);
		expect(runtime.calls).toEqual([]);
	});

	it("reads an earlier swarm by id, and refuses an empty one", async () => {
		const runtime = fakeRuntime({ swarm: true });
		registerSessionSwarmIpc(() => runtime as never);
		await call(SWARM_IPC_CHANNELS.READ_EARLIER, "s1", "swarm-0");
		expect(runtime.calls).toEqual([{ id: CODING_AGENT_SWARM_READ_EARLIER.id, input: { swarmId: "swarm-0" } }]);
		expect(() => call(SWARM_IPC_CHANNELS.READ_EARLIER, "s1", "")).toThrow(/Invalid swarm request/);
	});

	it("sends a direct message to a worker named with or without @", async () => {
		const runtime = fakeRuntime({ swarm: true });
		registerSessionSwarmIpc(() => runtime as never);
		expect(await call(SWARM_IPC_CHANNELS.DIRECT_MESSAGE, "s1", "@api", "check the tests")).toEqual({
			ok: true,
		});
		expect(runtime.calls).toEqual([
			{ id: CODING_AGENT_SWARM_DIRECT_MESSAGE.id, input: { worker: "api", text: "check the tests" } },
		]);
	});

	it.each([
		["the coordinator", "coordinator", "hi"],
		["everyone", "all", "hi"],
		["a name that is not a worker name", "Bad Name", "hi"],
		["an empty message", "api", "   "],
		["a non-string message", "api", 42],
	])("refuses a direct message to %s", (_label, worker, text) => {
		const runtime = fakeRuntime({ swarm: true });
		registerSessionSwarmIpc(() => runtime as never);
		expect(() => call(SWARM_IPC_CHANNELS.DIRECT_MESSAGE, "s1", worker, text)).toThrow(/Invalid swarm request/);
		expect(runtime.calls).toEqual([]);
	});

	it("ends with or without a choice and checks per-worker decisions", async () => {
		const runtime = fakeRuntime({ swarm: true });
		registerSessionSwarmIpc(() => runtime as never);
		await call(SWARM_IPC_CHANNELS.END, "s1");
		await call(SWARM_IPC_CHANNELS.END, "s1", { kind: "discard-all", extra: true });
		await call(SWARM_IPC_CHANNELS.END, "s1", { kind: "per-worker", decisions: { api: "land", ui: "discard" } });
		expect(runtime.calls.map((entry) => entry.input)).toEqual([
			{},
			{ choice: { kind: "discard-all" } },
			{ choice: { kind: "per-worker", decisions: { api: "land", ui: "discard" } } },
		]);
		expect(() => call(SWARM_IPC_CHANNELS.END, "s1", { kind: "per-worker", decisions: { api: "keep" } })).toThrow(
			/Invalid swarm request/,
		);
		expect(() => call(SWARM_IPC_CHANNELS.END, "s1", { kind: "land-some" })).toThrow(/Invalid swarm request/);
	});

	it("only accepts continue or end after a restart, and a landing id for undo and restore", async () => {
		const runtime = fakeRuntime({ swarm: true });
		registerSessionSwarmIpc(() => runtime as never);
		await call(SWARM_IPC_CHANNELS.RESUME_AFTER_RESTART, "s1", "continue");
		await call(SWARM_IPC_CHANNELS.UNDO_LANDING, "s1", "landing-1");
		await call(SWARM_IPC_CHANNELS.RESTORE_DISCARD, "s1", "landing-2");
		expect(runtime.calls).toEqual([
			{ id: CODING_AGENT_SWARM_RESUME_AFTER_RESTART.id, input: { decision: "continue" } },
			{ id: CODING_AGENT_SWARM_UNDO_LANDING.id, input: { landingId: "landing-1" } },
			{ id: CODING_AGENT_SWARM_RESTORE_DISCARD.id, input: { landingId: "landing-2" } },
		]);
		expect(() => call(SWARM_IPC_CHANNELS.RESUME_AFTER_RESTART, "s1", "maybe")).toThrow(/Invalid swarm request/);
		expect(() => call(SWARM_IPC_CHANNELS.UNDO_LANDING, "s1", "")).toThrow(/Invalid swarm request/);
		expect(() => call(SWARM_IPC_CHANNELS.UNDO_LANDING, "", "landing-1")).toThrow(/Invalid swarm request/);
	});

	it("answers sessions without a swarm instead of throwing", async () => {
		const runtime = fakeRuntime({ swarm: false });
		registerSessionSwarmIpc(() => runtime as never);
		expect(await call(SWARM_IPC_CHANNELS.BOARD_PAGE, "s1", {})).toEqual({ posts: [], hasMore: false });
		expect(await call(SWARM_IPC_CHANNELS.DIRECT_MESSAGE, "s1", "api", "hi")).toEqual({
			ok: false,
			error: "swarm-unavailable",
		});
		expect(runtime.calls).toEqual([]);
	});

	it("tells whether a session can run a swarm, and refuses a missing session id", async () => {
		registerSessionSwarmIpc(() => fakeRuntime({ swarm: true }) as never);
		expect(await call(SWARM_IPC_CHANNELS.AVAILABLE, "s1")).toBe(true);
		registerSessionSwarmIpc(() => fakeRuntime({ swarm: false }) as never);
		expect(await call(SWARM_IPC_CHANNELS.AVAILABLE, "s1")).toBe(false);
		expect(() => call(SWARM_IPC_CHANNELS.AVAILABLE, "")).toThrow(/Invalid swarm request/);
	});

	it("removes its handlers on teardown", () => {
		const teardown = registerSessionSwarmIpc(() => fakeRuntime({ swarm: true }) as never);
		teardown();
		expect(ipc.handlers.size).toBe(0);
	});
});

describe("swarm view replay on subscribe", () => {
	it("replays the current view as the observation the renderer reads", async () => {
		const replay = await readSwarmViewReplay(fakeRuntime({ swarm: true, view: VIEW }) as never, "s1");
		const event = { type: "session.extension", source: "extension", ...replay } as unknown as SessionEvent;
		expect(readCodingAgentSwarmViewObservation(event)).toEqual(VIEW);
	});

	it("replays nothing when the session has no swarm or the swarm has ended", async () => {
		await expect(readSwarmViewReplay(fakeRuntime({ swarm: false }) as never, "s1")).resolves.toBeNull();
		await expect(readSwarmViewReplay(fakeRuntime({ swarm: true, view: null }) as never, "s1")).resolves.toBeNull();
	});
});
