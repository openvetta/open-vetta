// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { AssistantMessage } from "@vetta/ai";
import type { HistoryEntry } from "@vetta/runtime-core";
import type { HistoryPatch } from "@vetta/runtime-core/conversation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSessionHistoryViewer } from "./useSessionHistoryViewer";

/** 当前仍在跟随的会话文件，以及向它推送变化的入口。 */
const viewers = new Map<string, (patch: HistoryPatch) => void>();
const subscribeViewer = async (path: string, handler: (patch: HistoryPatch) => void) => {
	if (path.endsWith("missing.jsonl")) throw new Error("ENOENT: no such file");
	viewers.set(path, handler);
	return () => {
		viewers.delete(path);
	};
};
vi.stubGlobal("window", Object.assign(globalThis.window, { vetta: { session: { subscribeViewer } } }));

afterEach(() => {
	viewers.clear();
});

const TASK: HistoryEntry = { type: "message", turnId: "turn-1", message: { role: "user", content: "task", timestamp: 1 } };

describe("useSessionHistoryViewer", () => {
	it("follows a running transcript, converting only what each push adds", async () => {
		const { result } = renderHook(() => useSessionHistoryViewer("/sessions/child.jsonl"));
		await waitFor(() => expect(viewers.has("/sessions/child.jsonl")).toBe(true));
		const push = viewers.get("/sessions/child.jsonl")!;

		act(() => push({ start: 0, entries: [TASK, reply("reading the file")] }));
		const first = result.current.messages;
		expect(first.map((item) => item.kind)).toEqual(["user", "agent"]);

		act(() => push({ start: 2, entries: [reply("done")] }));
		const second = result.current.messages;
		expect(second[0]).toBe(first[0]);
		expect(second[1]).toMatchObject({ kind: "agent", text: "reading the file\ndone" });
		expect(second[1]).not.toBe(first[1]);
	});

	it("stops following when the path changes or the view unmounts", async () => {
		const { result, rerender, unmount } = renderHook(({ path }) => useSessionHistoryViewer(path), {
			initialProps: { path: "/sessions/a.jsonl" as string | undefined },
		});
		await waitFor(() => expect(viewers.has("/sessions/a.jsonl")).toBe(true));
		act(() => viewers.get("/sessions/a.jsonl")!({ start: 0, entries: [TASK] }));
		expect(result.current.messages).toHaveLength(1);

		rerender({ path: "/sessions/b.jsonl" });
		expect(result.current.messages).toEqual([]);
		await waitFor(() => expect([...viewers.keys()]).toEqual(["/sessions/b.jsonl"]));

		unmount();
		expect(viewers.size).toBe(0);
	});

	it("reports a transcript that cannot be opened", async () => {
		const { result } = renderHook(() => useSessionHistoryViewer("/sessions/missing.jsonl"));

		await waitFor(() => expect(result.current.error).toBe("ENOENT: no such file"));
		expect(result.current.messages).toEqual([]);
	});
});

function reply(text: string): HistoryEntry {
	const message: AssistantMessage = {
		role: "assistant",
		content: [{ type: "text", text }],
		api: "openai-responses",
		provider: "test",
		model: "test-model",
		usage: {
			input: 1,
			output: 1,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: 2,
	};
	return { type: "message", turnId: "turn-1", message };
}
