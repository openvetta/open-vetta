import type { RuntimeToolDefinition, RuntimeToolExecutionRequest } from "@vetta/runtime-core/kernel";
import { describe, expect, it, vi } from "vitest";
import { HeavyCommandSlots, isHeavyCommand } from "../../../src/composition/swarm/heavy-commands.js";
import { SWARM_TOOL_PHASES } from "../../../src/composition/swarm/swarm-tool-phases.js";
import { createSwarmWorkerToolGate } from "../../../src/composition/swarm/worker-tool-gate.js";
import type { ToolInterceptionContext } from "../../../src/interception/tool/contracts.js";

const never = new AbortController().signal;
const settled = async (promise: Promise<unknown>) => {
	let done = false;
	void promise.then(
		() => {
			done = true;
		},
		() => {
			done = true;
		},
	);
	await new Promise((resolve) => setTimeout(resolve, 5));
	return done;
};

describe("telling builds and test suites from other commands", () => {
	it.each([
		"bun run test",
		"npm test -- --run src",
		"pnpm run build:web",
		"cd packages/app && CI=1 npx vitest --run | tail -20",
		"./node_modules/.bin/tsc --noEmit",
		"cargo clippy",
		"go test ./...",
		"python3 -m pytest -q",
		"./gradlew assembleDebug",
	])("%s is heavy", (command) => expect(isHeavyCommand(command)).toBe(true));

	it.each([
		"ls -la",
		"git log --oneline",
		"npm run dev",
		"cat build/test.txt",
		"grep -rn 'npm test' docs",
		"npx vitest --watch",
		"cargo --version",
		"echo make",
	])("%s is not", (command) => expect(isHeavyCommand(command)).toBe(false));
});

describe("slots for heavy commands", () => {
	it("runs a few at once and hands a freed slot to whoever waited longest", async () => {
		const slots = new HeavyCommandSlots(2);
		const first = await slots.acquire(never);
		await slots.acquire(never);
		const third = slots.acquire(never);
		const fourth = slots.acquire(never);
		expect(await settled(third)).toBe(false);

		first();
		first();

		expect(await settled(third)).toBe(true);
		expect(await settled(fourth)).toBe(false);
		(await third)();
		expect(await settled(fourth)).toBe(true);
	});

	it("leaves the queue when the turn is stopped", async () => {
		const slots = new HeavyCommandSlots(1);
		const release = await slots.acquire(never);
		const stop = new AbortController();
		const stopped = slots.acquire(stop.signal);
		stop.abort(new Error("stopped"));
		await expect(stopped).rejects.toThrow("stopped");
		release();
		expect(await settled(slots.acquire(never))).toBe(true);
	});

	it("stops waiting behind a command that never returns", async () => {
		const slots = new HeavyCommandSlots(1, 10);
		await slots.acquire(never);
		(await slots.acquire(never))();
	});
});

describe("a worker's commands", () => {
	const contextOf = (input: Record<string, unknown>, reportPhase = vi.fn()): ToolInterceptionContext => ({
		tool: { name: "bash" } as RuntimeToolDefinition,
		request: { signal: never, reportPhase } as unknown as RuntimeToolExecutionRequest,
		frameContext: undefined,
		input,
	});
	const gateOf = (heavyCommands: HeavyCommandSlots) =>
		createSwarmWorkerToolGate({
			kind: "general",
			executionMode: "full-access",
			dangerousCommandFlags: [],
			heavyCommands,
		});

	it("queue for tests only, say so while they wait, and free the slot even when they fail", async () => {
		const slots = new HeavyCommandSlots(1);
		const [alpha, beta] = [gateOf(slots), gateOf(slots)];
		const testing = contextOf({ command: "npm test" });
		const running = await alpha.before?.(testing);
		const reportPhase = vi.fn();
		const waiting = beta.before?.(contextOf({ command: "npm test" }, reportPhase)) ?? Promise.resolve(undefined);

		expect(await settled(waiting)).toBe(false);
		expect(reportPhase.mock.calls).toEqual([[SWARM_TOOL_PHASES.commandQueued]]);
		expect(await beta.before?.(contextOf({ command: "ls" }))).toBeUndefined();
		expect(await beta.before?.(contextOf({ command: "npm test", run_in_background: true }))).toBeUndefined();

		await alpha.onError?.({ ...testing, state: running?.state, error: new Error("exit 1") });
		const turn = await waiting;
		expect(reportPhase).toHaveBeenLastCalledWith(SWARM_TOOL_PHASES.commandRunning);
		await beta.after?.({ ...testing, state: turn?.state, result: { content: [] } });
		expect(await settled(slots.acquire(never))).toBe(true);
	});
});
