import type { ChatConversationItem } from "@shared/store/atoms";
import type { AssistantMessage, Message } from "@vetta/ai";
import type { HistoryEntry } from "@vetta/runtime-core";
import { describe, expect, it } from "vitest";
import { fullHistoryToChat } from "./chat-service";
import { createHistoryChatProjector } from "./history-chat-projector";

/** 子代理的典型记录：一条任务，随后多轮「说明 + 工具调用 → 工具结果 → 计时」。 */
const SUBAGENT_RUN: HistoryEntry[] = [
	message({ role: "user", content: "PERF-CHILD:0 按脚本工作", timestamp: 1 }, "turn-1"),
	message(assistant([text("先读文件"), toolCall("call-1", "read")]), "turn-1"),
	message(toolResult("call-1", "line 1"), "turn-1"),
	toolTiming("call-1", "read"),
	message(assistant([text("再写文件"), toolCall("call-2", "write")]), "turn-1"),
	message(toolResult("call-2", "written", true), "turn-1"),
	toolTiming("call-2", "write"),
	message(assistant([text("完成")]), "turn-1"),
	{ type: "assistant_turn_timing", timing: { startedAt: 10, endedAt: 70, durationMs: 60 }, timestamp: "t" },
];

/** 失败后自动重试成功、最后一轮再次失败且已写入计时，以及压缩、唤醒与附件标记。 */
const RETRIES_AND_MARKERS: HistoryEntry[] = [
	{ type: "prompt_attachments_marker", attachments: [{ kind: "file", path: "/tmp/a.txt" }], timestamp: "t" },
	message({ role: "user", content: "first", timestamp: 1 }, "turn-1"),
	message(assistant([], { stopReason: "error", errorMessage: "overloaded" }), "turn-1"),
	{ type: "error", turnId: "turn-1", message: "overloaded", timestamp: "t" },
	message(assistant([text("retried")]), "turn-2"),
	{ type: "assistant_turn_timing", timing: { startedAt: 1, endedAt: 9, durationMs: 8 }, timestamp: "t" },
	{ type: "custom_marker", customType: "task-notification", displayText: "build finished", timestamp: "t" },
	{ type: "compaction", turnId: "turn-3", summary: "earlier work", tokensBefore: 900, timestamp: "t" },
	message({ role: "user", content: "second", timestamp: 2 }, "turn-3"),
	message(assistant([], { stopReason: "error", errorMessage: "rate limited" }), "turn-3"),
	{ type: "assistant_turn_timing", timing: { startedAt: 20, endedAt: 25, durationMs: 5 }, timestamp: "t" },
	{ type: "compaction", turnId: "turn-4", summary: "later work", tokensBefore: 1200, timestamp: "t" },
];

describe("history chat projector", () => {
	it.each([
		["a subagent run", SUBAGENT_RUN],
		["retries, compaction and markers", RETRIES_AND_MARKERS],
	])("shows the same conversation as a whole conversion after every appended entry of %s", (_name, history) => {
		const projector = createHistoryChatProjector();
		for (let index = 0; index < history.length; index++) {
			const shown = projector.apply({ start: index, entries: [history[index] as HistoryEntry] });
			expect(shown).toEqual(fullHistoryToChat(history.slice(0, index + 1)));
		}
	});

	it("converts only the appended entries and keeps every unchanged message and block", () => {
		const projector = createHistoryChatProjector();
		const known = watchReads(SUBAGENT_RUN.slice(0, 4));
		const before = projector.apply({ start: 0, entries: known.entries });
		const firstReply = agentAt(before, 1);
		known.reads = 0;

		const after = projector.apply({ start: known.entries.length, entries: SUBAGENT_RUN.slice(4, 6) });

		expect(known.reads).toBe(0);
		expect(after).toEqual(fullHistoryToChat(SUBAGENT_RUN.slice(0, 6)));
		expect(after[0]).toBe(before[0]);
		const reply = agentAt(after, 1);
		expect(reply).not.toBe(firstReply);
		// 第一次工具调用已经有结果和计时，没有再变，保持同一个对象，界面不必重画它。
		expect(reply.blocks.slice(0, 2)).toEqual(firstReply.blocks);
		reply.blocks.slice(0, 2).forEach((block, index) => {
			expect(block).toBe(firstReply.blocks[index]);
		});
	});

	it("updates an earlier tool call in place of its old snapshot when its result arrives later", () => {
		const projector = createHistoryChatProjector();
		const before = projector.apply({ start: 0, entries: SUBAGENT_RUN.slice(0, 2) });
		const pending = agentAt(before, 1).blocks[1];

		const after = projector.apply({ start: 2, entries: SUBAGENT_RUN.slice(2, 3) });

		expect(pending).toMatchObject({ type: "tool_call", toolCallId: "call-1" });
		expect(pending).not.toHaveProperty("result");
		expect(agentAt(after, 1).blocks[1]).toMatchObject({ toolCallId: "call-1", result: "line 1", status: "success" });
	});

	it("rebuilds from the first replaced entry when the history tail is rewritten", () => {
		const projector = createHistoryChatProjector();
		const original = [
			message({ role: "user", content: "task", timestamp: 1 }, "turn-1"),
			message(assistant([text("first answer")]), "turn-1"),
			message({ role: "user", content: "follow up", timestamp: 2 }, "turn-2"),
			message(assistant([text("second answer")]), "turn-2"),
		];
		projector.apply({ start: 0, entries: original });
		const edited = [message({ role: "user", content: "follow up, edited", timestamp: 3 }, "turn-3")];

		const after = projector.apply({ start: 2, entries: edited });

		expect(after).toEqual(fullHistoryToChat([...original.slice(0, 2), ...edited]));
		expect(after.map((item) => item.kind === "user" && item.text)).toEqual(["task", false, "follow up, edited"]);
	});

	it("rejects a patch that skips entries it never received", () => {
		const projector = createHistoryChatProjector();
		projector.apply({ start: 0, entries: SUBAGENT_RUN.slice(0, 1) });

		expect(() => projector.apply({ start: 3, entries: [] })).toThrow(/starts at 3/);
	});
});

/** 条目交给投影器之后还被读取，说明它把旧条目又转换了一遍。 */
function watchReads(history: readonly HistoryEntry[]): { entries: HistoryEntry[]; reads: number } {
	const watched = { entries: [] as HistoryEntry[], reads: 0 };
	watched.entries = history.map(
		(entry) =>
			new Proxy(entry, {
				get(target, key, receiver) {
					watched.reads++;
					return Reflect.get(target, key, receiver);
				},
			}),
	);
	return watched;
}

function agentAt(items: readonly ChatConversationItem[], index: number) {
	const item = items[index];
	if (item?.kind !== "agent") throw new Error(`item ${index} is not a reply`);
	return item;
}

function message(value: Message, turnId: string): HistoryEntry {
	return { type: "message", turnId, message: value };
}

function text(value: string) {
	return { type: "text" as const, text: value };
}

function toolCall(id: string, name: string) {
	return { type: "toolCall" as const, id, name, arguments: { path: "big.txt" } };
}

function assistant(content: AssistantMessage["content"], overrides: Partial<AssistantMessage> = {}): AssistantMessage {
	return {
		role: "assistant",
		content,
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
		timestamp: 1,
		...overrides,
	};
}

function toolResult(toolCallId: string, output: string, isError = false): Message {
	return {
		role: "toolResult",
		toolCallId,
		toolName: "read",
		content: [{ type: "text", text: output }],
		isError,
		timestamp: 1,
	};
}

function toolTiming(toolCallId: string, toolName: string): HistoryEntry {
	return { type: "tool_timing", toolCallId, toolName, startedAt: 5, durationMs: 3, phases: [], timestamp: "t" };
}
