import {
	type AssistantMessage,
	AssistantMessageEventStream,
	type Message,
	type Model,
	type UserMessage,
} from "@vetta/ai";
import { describe, expect, it } from "vitest";
import {
	type AgentSession,
	type ConversationMetadata,
	type ConversationRepository,
	type CreateConversationInput,
	createAgentSession,
	type RuntimeSnapshot,
	type RuntimeToolDefinition,
	type SessionContextRecord,
	StaticRuntimeSnapshotProvider,
	type StoredConversation,
	type StoredSessionEvent,
	TurnPipeline,
} from "../../src/kernel/index.js";
import { StatelessAgentCoreTurnEngine } from "../../src/kernel/stateless-agent-core-turn-engine.js";

// 后台任务完成时回合可能还在跑工具；通知应在同一回合的下一次模型调用送达（openvetta/open-vetta#116）。
describe("AgentSession context delivered during an active turn", () => {
	it("reaches the next model call of the same turn instead of waiting for a continuation turn", async () => {
		const harness = await createHarness({
			responses: [toolUse([call("call-1", "wait")]), text("saw the notification")],
			tools: [{ name: "wait", output: "waited", notifies: "task finished" }],
		});

		await harness.session.send({ message: user("start") });
		await Promise.all(harness.notifications);

		expect(harness.modelRequests).toHaveLength(2);
		expect(texts(harness.modelRequests[1])).toEqual(["start", "", "waited", "task finished"]);
		expect(await harness.turnIds()).toEqual(["turn-1"]);
		expect(await harness.contextAppendedTurnIds()).toEqual(["turn-1"]);
		// Team attempts await this promise to learn when the turn that consumed the records is over.
		expect(harness.stateWhenNotificationSettled).toEqual(["idle"]);
	});

	it("runs every tool call of the batch before delivering the notification", async () => {
		const harness = await createHarness({
			responses: [toolUse([call("call-1", "wait"), call("call-2", "echo")]), text("saw the notification")],
			tools: [
				{ name: "wait", output: "waited", notifies: "task finished" },
				{ name: "echo", output: "echoed" },
			],
		});

		await harness.session.send({ message: user("start") });
		await Promise.all(harness.notifications);

		expect(harness.executedTools).toEqual(["wait", "echo"]);
		expect(texts(harness.modelRequests[1])).toEqual(["start", "", "waited", "echoed", "task finished"]);
		expect(await harness.turnIds()).toEqual(["turn-1"]);
	});

	it("starts exactly one continuation turn when the notification arrives during the final model call", async () => {
		const harness = await createHarness({
			responses: [text("done"), text("continued")],
			tools: [],
			duringModelCall: (index, notify) => {
				if (index === 0) notify("task finished");
			},
		});

		await harness.session.send({ message: user("start") });
		await Promise.all(harness.notifications);

		expect(harness.modelRequests).toHaveLength(2);
		expect(texts(harness.modelRequests[1])).toEqual(["start", "done", "task finished"]);
		expect(await harness.turnIds()).toEqual(["turn-1", "turn-2"]);
		expect(await harness.contextAppendedTurnIds()).toEqual(["turn-2"]);
	});
});

async function createHarness(options: {
	readonly responses: readonly AssistantMessage[];
	/** notifies 模拟后台任务恰好在该工具执行期间完成。 */
	readonly tools: readonly { readonly name: string; readonly output: string; readonly notifies?: string }[];
	readonly duringModelCall?: (index: number, notify: (text: string) => void) => void;
}) {
	const repository = new InMemoryConversationRepository();
	const modelRequests: Message[][] = [];
	const notifications: Promise<void>[] = [];
	const executedTools: string[] = [];
	const stateWhenNotificationSettled: string[] = [];
	let session: AgentSession | undefined;
	const notify = (value: string) => {
		if (!session) throw new Error("session is not ready");
		const current = session;
		const delivered = current.requestContinuation([notificationRecord(value)]);
		notifications.push(delivered.then(() => void stateWhenNotificationSettled.push(current.state)));
	};
	const engine = new StatelessAgentCoreTurnEngine({
		model: model(),
		streamFn: (_model, context) => {
			const index = modelRequests.length;
			modelRequests.push([...context.messages]);
			options.duringModelCall?.(index, notify);
			return recordedStream(options.responses[index] ?? text("continued"));
		},
	});
	let turn = 0;
	const pipeline = new TurnPipeline({
		repository,
		snapshotProvider: new StaticRuntimeSnapshotProvider(snapshot(options.tools.map(tool))),
		turnEngine: engine,
		eventSink: { publish: async () => undefined },
		clock: { now: () => 100 },
		idGenerator: {
			next: () => {
				turn += 1;
				return `turn-${turn}`;
			},
		},
	});
	session = await createAgentSession({ id: "session-1", pipeline });
	const events = async () => (await repository.load("session-1")).events;
	return {
		session,
		modelRequests,
		notifications,
		executedTools,
		stateWhenNotificationSettled,
		turnIds: async () => (await events()).flatMap((event) => (event.type === "turn.started" ? [event.turnId] : [])),
		contextAppendedTurnIds: async () =>
			(await events()).flatMap((event) =>
				event.type === "context.appended" && event.record.type === "task-notification" ? [event.turnId] : [],
			),
	};

	function tool(spec: (typeof options.tools)[number]): RuntimeToolDefinition {
		return {
			name: spec.name,
			label: spec.name,
			description: `Tool ${spec.name}`,
			inputSchema: { type: "object" },
			async execute() {
				executedTools.push(spec.name);
				if (spec.notifies) notify(spec.notifies);
				return { content: [{ type: "text", text: spec.output }] };
			},
		};
	}
}

class InMemoryConversationRepository implements ConversationRepository {
	private readonly conversations = new Map<string, StoredConversation>();

	async create(input: CreateConversationInput): Promise<ConversationMetadata> {
		const conversation: StoredConversation = {
			sessionId: input.sessionId,
			createdAt: input.createdAt,
			version: 0,
			messages: [],
			events: [],
		};
		this.conversations.set(input.sessionId, conversation);
		return conversation;
	}

	async load(sessionId: string): Promise<StoredConversation> {
		const conversation = this.conversations.get(sessionId);
		if (!conversation) throw new Error(`Conversation not found: ${sessionId}`);
		return conversation;
	}

	async append(
		sessionId: string,
		expectedVersion: number,
		events: readonly StoredSessionEvent[],
	): Promise<{ readonly version: number }> {
		const conversation = await this.load(sessionId);
		if (conversation.version !== expectedVersion) {
			throw new Error(`Version mismatch: expected ${expectedVersion}, received ${conversation.version}`);
		}
		const messages = [...conversation.messages];
		for (const event of events) {
			if (event.type === "message.appended") messages.push(event.message);
			if (event.type === "context.appended" && event.record.modelVisible) {
				messages.push({ role: "user", content: event.record.content, timestamp: event.timestamp });
			}
		}
		const version = expectedVersion + events.length;
		this.conversations.set(sessionId, {
			...conversation,
			version,
			messages,
			events: [...conversation.events, ...events],
		});
		return { version };
	}

	async saveSnapshot(): Promise<void> {}

	async close(): Promise<void> {}
}

function notificationRecord(text: string): SessionContextRecord {
	return { type: "task-notification", content: [{ type: "text", text }], modelVisible: true, display: true };
}

function texts(messages: readonly Message[] | undefined): string[] {
	return (messages ?? []).map((message) => {
		if (typeof message.content === "string") return message.content;
		return message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
	});
}

function recordedStream(message: AssistantMessage): AssistantMessageEventStream {
	const stream = new AssistantMessageEventStream();
	queueMicrotask(() => {
		stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message });
	});
	return stream;
}

function model(): Model<"openai-responses"> {
	return {
		id: "recorded-model",
		name: "Recorded Model",
		api: "openai-responses",
		provider: "openai",
		baseUrl: "https://example.invalid",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 8_000,
		maxTokens: 1_000,
	};
}

function snapshot(tools: readonly RuntimeToolDefinition[]): RuntimeSnapshot {
	return {
		id: "snapshot-1",
		instructions: [{ id: "base", content: "Base instruction", priority: 0 }],
		tools: new Map(tools.map((entry) => [entry.name, entry])),
		contextProviders: [],
		contextStrategy: {
			async prepare(input) {
				return { messages: input.messages, estimatedTokens: 0 };
			},
		},
		toolPolicy: { authorize: async () => true },
		tokenBudget: 8_000,
		reservedOutputTokens: 1_000,
		observers: [],
	};
}

function user(content: string): UserMessage {
	return { role: "user", content, timestamp: 1 };
}

function call(id: string, name: string): AssistantMessage["content"][number] {
	return { type: "toolCall", id, name, arguments: {} };
}

function toolUse(content: AssistantMessage["content"]): AssistantMessage {
	return assistant(content, "toolUse");
}

function text(value: string): AssistantMessage {
	return assistant([{ type: "text", text: value }], "stop");
}

function assistant(content: AssistantMessage["content"], stopReason: AssistantMessage["stopReason"]): AssistantMessage {
	return {
		role: "assistant",
		content,
		api: "openai-responses",
		provider: "openai",
		model: "recorded-model",
		usage: {
			input: 1,
			output: 1,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		timestamp: 2,
	};
}
