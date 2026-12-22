import type { RuntimeSession, SessionEvent } from "@vetta/runtime-core";
import type { SubagentChildEvent } from "@vetta/runtime-subagents";
import { describe, expect, it, vi } from "vitest";
import { createCodingAgentSubagentChildHandle } from "../../src/composition/subagent/child-handle.js";
import { CODING_AGENT_BACKGROUND_TASK_SETTLED_OBSERVATION } from "../../src/execution/background/background-work-session-extension-contract.js";
import { CODING_AGENT_TODO_OBSERVATION } from "../../src/features/todo/todo-session-extension-contract.js";

describe("Coding Agent Subagent child handle", () => {
	it("publishes live todo progress from the child Session Extension observation", () => {
		const listeners = new Set<(event: SessionEvent) => void>();
		const session = {
			sessionId: "child-1",
			hasExtension: () => true,
			invokeExtensionSync: () => [
				{ id: 1, content: "inspect", status: "done" },
				{ id: 2, content: "change", status: "pending" },
			],
			subscribe: (listener: (event: SessionEvent) => void) => {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
			readState: () => ({ isStreaming: false }),
			readMessages: () => [],
			prompt: async () => {},
			abort: async () => {},
			dispose: async () => {},
		} as unknown as RuntimeSession;
		const onTodoItemsChanged = vi.fn();
		const handle = createCodingAgentSubagentChildHandle({
			session,
			appendContext: () => {},
			deliverContext: async () => {},
			steer: async () => false,
			stopProcesses: async () => {},
			disposeComposition: async () => {},
			onTodoItemsChanged,
		});

		expect(onTodoItemsChanged).toHaveBeenCalledWith([
			{ id: 1, content: "inspect", status: "done" },
			{ id: 2, content: "change", status: "pending" },
		]);
		for (const listener of listeners) {
			listener({
				type: "session.extension",
				schemaVersion: 1,
				sessionId: "child-1",
				eventId: "event-1",
				timestamp: 1,
				source: "agent",
				extensionId: CODING_AGENT_TODO_OBSERVATION.extensionId,
				event: CODING_AGENT_TODO_OBSERVATION.event,
				payload: [
					{ id: 1, content: "inspect", status: "done" },
					{ id: 2, content: "change", status: "done" },
				],
			});
		}

		expect(onTodoItemsChanged).toHaveBeenLastCalledWith([
			{ id: 1, content: "inspect", status: "done" },
			{ id: 2, content: "change", status: "done" },
		]);
		void handle.dispose();
		expect(listeners).toHaveLength(0);
	});

	it("commits wake context with its prompt, steers only a running turn and stops the child's processes", async () => {
		const prompts: unknown[] = [];
		let running = true;
		let stopped = 0;
		const handle = createCodingAgentSubagentChildHandle({
			session: fakeSession({ prompt: async (request: unknown) => prompts.push(request) }),
			appendContext: () => {},
			deliverContext: async () => {},
			steer: async () => running,
			stopProcesses: async () => {
				stopped += 1;
			},
			disposeComposition: async () => {},
		});

		await handle.prompt("answer @coordinator", [{ type: "swarm-post", text: "coordinator: which file?" }]);
		await handle.steer?.("also check the tests");
		running = false;
		await expect(handle.steer?.("too late")).rejects.toThrow(/no running turn/);
		await handle.stopProcesses?.();

		expect(prompts).toEqual([
			{
				text: "answer @coordinator",
				metadata: { modelAuthored: true },
				context: [
					{
						type: "swarm-post",
						content: [{ type: "text", text: "coordinator: which file?" }],
						modelVisible: true,
						display: false,
					},
				],
			},
		]);
		expect(stopped).toBe(1);
	});

	it("reports the oldest running background command as its wait and signals when background work settles", () => {
		const listeners = new Set<(event: SessionEvent) => void>();
		const handle = createCodingAgentSubagentChildHandle({
			session: fakeSession({
				hasExtension: () => true,
				invokeExtensionSync: () => [
					{ ...task("b2", "npm test", 20), status: "running" },
					{ ...task("b1", "codex exec", 10), status: "running" },
					{ ...task("b0", "ls", 5), status: "completed" },
				],
				subscribe: (listener: (event: SessionEvent) => void) => {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
			}),
			appendContext: () => {},
			deliverContext: async () => {},
			steer: async () => false,
			stopProcesses: async () => {},
			disposeComposition: async () => {},
		});
		const events: SubagentChildEvent[] = [];
		handle.subscribe((event) => events.push(event));

		for (const listener of listeners) {
			listener({
				type: "session.extension",
				schemaVersion: 1,
				sessionId: "child-1",
				eventId: "event-2",
				timestamp: 2,
				source: "tool",
				extensionId: CODING_AGENT_BACKGROUND_TASK_SETTLED_OBSERVATION.extensionId,
				event: CODING_AGENT_BACKGROUND_TASK_SETTLED_OBSERVATION.event,
				payload: { ...task("b0", "ls", 5), status: "completed", exitCode: 0, endedAt: 6 },
			});
		}

		expect(handle.readWait?.()).toEqual({ kind: "background-command", label: "codex exec", since: 10 });
		expect(events).toEqual([{ type: "background_settled" }]);
	});
});

function fakeSession(overrides: Record<string, unknown>): RuntimeSession {
	return {
		sessionId: "child-1",
		hasExtension: () => false,
		subscribe: () => () => {},
		readState: () => ({ isStreaming: false }),
		readMessages: () => [],
		prompt: async () => {},
		abort: async () => {},
		dispose: async () => {},
		...overrides,
	} as unknown as RuntimeSession;
}

function task(id: string, command: string, startedAt: number) {
	return { id, command, cwd: "/repo", outputFile: `/tmp/${id}.log`, startedAt, tail: "" };
}
