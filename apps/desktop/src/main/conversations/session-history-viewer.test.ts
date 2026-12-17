import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HistoryEntry } from "@vetta/runtime-core";
import type { HistoryPatch } from "@vetta/runtime-core/conversation";
import type { MessageAppendedEvent } from "@vetta/runtime-core/kernel";
import {
	FileConversationRepository,
	FileConversationRuntimeSessionFileHistoryReader,
} from "@vetta/runtime-node/conversation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openSessionHistoryViewer, type SessionHistoryViewerOptions } from "./session-history-viewer.js";

const roots: string[] = [];

afterEach(async () => {
	vi.useRealTimers();
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("session history viewer", () => {
	it("pushes the same bytes for one appended reply whether the transcript is short or long", async () => {
		const reader = new FileConversationRuntimeSessionFileHistoryReader();
		const pushes: Record<string, HistoryPatch[]> = {};
		const changed = new Map<string, () => void>();
		const options = (name: string): SessionHistoryViewerOptions => ({
			read: (path) => reader.read(path),
			watch: (path, onChange) => {
				changed.set(path, onChange);
				return { close() {} };
			},
			send: (patch) => {
				pushes[name] = [...(pushes[name] ?? []), patch];
			},
			debounceMs: 0,
		});

		const short = await createSession("short", 2);
		const long = await createSession("long", 400);
		const shortViewer = await openSessionHistoryViewer(short.path, options("short"));
		const longViewer = await openSessionHistoryViewer(long.path, options("long"));
		expect(shortViewer.initial.entries).toHaveLength(2);
		expect(longViewer.initial.entries).toHaveLength(400);

		for (const session of [short, long]) {
			await session.append("the same final answer");
			changed.get(session.path)?.();
		}
		await vi.waitFor(() => expect(Object.keys(pushes)).toHaveLength(2));

		expect(pushes.short).toEqual([{ start: 2, entries: [expect.objectContaining({ type: "message" })] }]);
		expect(pushes.long).toEqual([{ start: 400, entries: [expect.objectContaining({ type: "message" })] }]);
		// 两边只差节点编号的位数（event-3 与 event-403）。
		const bytes = (patch: unknown) => JSON.stringify(patch).length;
		expect(bytes(pushes.long?.[0]) - bytes(pushes.short?.[0])).toBeLessThanOrEqual(8);
		expect(bytes(pushes.long?.[0]) * 100).toBeLessThan(bytes(longViewer.initial));
		shortViewer.close();
		longViewer.close();
	});

	it("replaces the tail from the first rewritten entry", async () => {
		const [task, answer, followUp] = [entry("task"), entry("answer"), entry("follow up")];
		const edited = entry("follow up, edited");
		const harness = fakeFile([task, answer, followUp]);
		const viewer = await openSessionHistoryViewer("/session.jsonl", harness.options);

		harness.write([task, answer, edited]);
		await vi.waitFor(() => expect(harness.sent).toHaveLength(1));

		expect(viewer.initial).toEqual({ start: 0, entries: [task, answer, followUp] });
		expect(harness.sent).toEqual([{ start: 2, entries: [edited] }]);
	});

	it("merges a burst of change notifications and skips reads that changed nothing", async () => {
		vi.useFakeTimers();
		const task = entry("task");
		const harness = fakeFile([task]);
		await openSessionHistoryViewer("/session.jsonl", harness.options);
		harness.reads = 0;

		harness.notify();
		harness.notify();
		harness.notify();
		await vi.advanceTimersByTimeAsync(80);

		expect(harness.reads).toBe(1);
		expect(harness.sent).toEqual([]);
	});

	it("stops reading and pushing once closed", async () => {
		vi.useFakeTimers();
		const harness = fakeFile([entry("task")]);
		const viewer = await openSessionHistoryViewer("/session.jsonl", harness.options);

		harness.write([entry("task"), entry("late reply")]);
		viewer.close();
		await vi.advanceTimersByTimeAsync(200);

		expect(harness.sent).toEqual([]);
		expect(harness.closed).toBe(true);
	});

	it("releases the watcher when the first read fails", async () => {
		const harness = fakeFile([]);
		harness.options.read = async () => {
			throw new Error("Unsupported native conversation file");
		};

		await expect(openSessionHistoryViewer("/session.jsonl", harness.options)).rejects.toThrow(/Unsupported/);
		expect(harness.closed).toBe(true);
	});
});

function entry(text: string): HistoryEntry {
	return { type: "message", message: { role: "user", content: text, timestamp: 1 } };
}

/** 一个内存里的会话文件：写入会通知查看器，读取返回当前的条目对象。 */
function fakeFile(initial: HistoryEntry[]) {
	let history = initial;
	let notify: () => void = () => {};
	const harness = {
		sent: [] as HistoryPatch[],
		reads: 0,
		closed: false,
		notify: () => notify(),
		write(next: HistoryEntry[]) {
			history = next;
			notify();
		},
		options: {
			read: async () => {
				harness.reads++;
				return { history };
			},
			watch: (_path: string, onChange: () => void) => {
				notify = onChange;
				return {
					close: () => {
						harness.closed = true;
					},
				};
			},
			send: (patch: HistoryPatch) => harness.sent.push(patch),
		} as { -readonly [K in keyof SessionHistoryViewerOptions]: SessionHistoryViewerOptions[K] },
	};
	return harness;
}

async function createSession(sessionId: string, messages: number) {
	const rootDir = await mkdtemp(join(tmpdir(), "vetta-history-viewer-"));
	roots.push(rootDir);
	const repository = new FileConversationRepository({ rootDir });
	await repository.create({ sessionId, createdAt: 1 });
	let version = 0;
	const append = async (events: MessageAppendedEvent[]) => {
		version = (await repository.append(sessionId, version, events)).version;
	};
	await append(
		Array.from({ length: messages }, (_, index) =>
			index % 2 === 0 ? userMessage(sessionId, `question ${index}`) : assistantMessage(sessionId, `answer ${index}`),
		),
	);
	return {
		path: repository.resolveConversationPath(sessionId),
		append: async (text: string) => {
			await append([assistantMessage(sessionId, text)]);
			await repository.close();
		},
	};
}

function userMessage(sessionId: string, text: string): MessageAppendedEvent {
	return {
		type: "message.appended",
		sessionId,
		turnId: "turn-1",
		message: { role: "user", content: text, timestamp: 2 },
		timestamp: 2,
	};
}

function assistantMessage(sessionId: string, text: string): MessageAppendedEvent {
	return {
		type: "message.appended",
		sessionId,
		turnId: "turn-1",
		message: {
			role: "assistant",
			content: [{ type: "text", text }],
			api: "openai-responses",
			provider: "openai",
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
			timestamp: 3,
		},
		timestamp: 3,
	};
}
