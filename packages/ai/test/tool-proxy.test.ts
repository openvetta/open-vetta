import { describe, expect, it } from "vitest";
import type {
	AssistantMessage,
	AssistantMessageEvent,
	Context,
	ToolCall,
	ToolResultMessage,
	UserMessage,
} from "../src/protocol/index.js";
import { toProtocolAssistantMessage } from "../src/protocol/message-factory.js";
import { decodeToolProxyMessage, decodeToolProxyStream, encodeToolProxy } from "../src/runtime/tool-proxy.js";
import { AssistantMessageEventStream } from "../src/utils/event-stream.js";

const PROXY = { name: "call_tool", description: "Call a loaded tool by name." } as const;

describe("encodeToolProxy", () => {
	it("declares the proxy after every other tool and leaves untouched messages as they are", () => {
		const context: Context = {
			systemPrompt: "system",
			messages: [user("hello"), assistant([directCall("read", { path: "a.ts" })]), toolResult("c-read", "read")],
			tools: [tool("read"), tool("tool_search")],
		};

		const encoded = encodeToolProxy(context, PROXY);

		expect(encoded.tools?.map(({ name }) => name)).toEqual(["read", "tool_search", "call_tool"]);
		expect(encoded.tools?.at(-1)?.description).toBe(PROXY.description);
		expect(encoded.tools?.at(-1)?.parameters).toMatchObject({
			type: "object",
			required: ["name", "arguments"],
			properties: { name: { type: "string" }, arguments: { type: "object" } },
		});
		expect(encoded.messages).toBe(context.messages);
		expect(encoded.systemPrompt).toBe("system");
		expect(context.tools?.map(({ name }) => name)).toEqual(["read", "tool_search"]);
	});

	it("declares the proxy when the request had no tools", () => {
		const encoded = encodeToolProxy({ messages: [] }, PROXY);

		expect(encoded.tools?.map(({ name }) => name)).toEqual(["call_tool"]);
	});

	it("replays a proxied call as a call to the proxy, keeping its id and thought signature", () => {
		const context: Context = {
			messages: [
				user("look it up"),
				assistant([
					{ type: "text", text: "on it" },
					proxiedCall("docs-1", "mcp_docs_lookup", { query: "cache" }, "sig-1"),
					directCall("read", { path: "a.ts" }),
				]),
				toolResult("docs-1", "mcp_docs_lookup"),
				toolResult("c-read", "read"),
			],
			tools: [],
		};

		const encoded = encodeToolProxy(context, PROXY);

		expect(encoded.messages[1]).toEqual(
			assistant([
				{ type: "text", text: "on it" },
				{
					type: "toolCall",
					id: "docs-1",
					name: "call_tool",
					arguments: { name: "mcp_docs_lookup", arguments: { query: "cache" } },
					thoughtSignature: "sig-1",
				},
				directCall("read", { path: "a.ts" }),
			]),
		);
		expect(JSON.stringify(encoded.messages[1])).not.toContain("proxied");
		expect(
			encoded.messages.map((message) => (message.role === "toolResult" ? message.toolName : message.role)),
		).toEqual(["user", "assistant", "call_tool", "read"]);
		// The product's own history keeps the real names.
		expect((context.messages[1] as AssistantMessage).content[1]).toMatchObject({
			name: "mcp_docs_lookup",
			proxied: true,
		});
	});

	it("names only the results that answer a proxied call after the proxy", () => {
		const context: Context = {
			messages: [
				user("one"),
				assistant([proxiedCall("shared", "mcp_docs_lookup", {})]),
				toolResult("shared", "mcp_docs_lookup"),
				user("two"),
				assistant([directCall("mcp_docs_lookup", {}, "shared")]),
				toolResult("shared", "mcp_docs_lookup"),
			],
		};

		const names = encodeToolProxy(context, PROXY).messages.flatMap((message) =>
			message.role === "toolResult" ? [message.toolName] : [],
		);

		expect(names).toEqual(["call_tool", "mcp_docs_lookup"]);
	});

	it("refuses a request that already holds a tool with the proxy's name", () => {
		expect(() => encodeToolProxy({ messages: [], tools: [tool("call_tool")] }, PROXY)).toThrow(/call_tool/);
	});
});

describe("decodeToolProxyMessage", () => {
	it("survives the protocol projection hosts persist", () => {
		const decoded = decodeToolProxyMessage(
			assistant([wireCall("c-1", { name: "mcp_docs_lookup", arguments: {} })]),
			PROXY,
		);

		expect(toProtocolAssistantMessage(decoded).content[0]).toMatchObject({ name: "mcp_docs_lookup", proxied: true });
	});

	it("returns the model's call to the proxy as a proxied call to the tool it names", () => {
		const message = assistant([wireCall("c-1", { name: "mcp_docs_lookup", arguments: { query: "cache" } }, "sig")]);

		expect(decodeToolProxyMessage(message, PROXY).content).toEqual([
			{
				type: "toolCall",
				id: "c-1",
				name: "mcp_docs_lookup",
				arguments: { query: "cache" },
				proxied: true,
				thoughtSignature: "sig",
			},
		]);
	});

	it("accepts a call without arguments as a call with empty input", () => {
		const decoded = decodeToolProxyMessage(assistant([wireCall("c-1", { name: "mcp_docs_index" })]), PROXY);

		expect(decoded.content[0]).toMatchObject({ name: "mcp_docs_index", arguments: {}, proxied: true });
	});

	it("leaves calls to other tools and calls it cannot decode as they are", () => {
		const undecodable = [
			wireCall("c-1", {}),
			wireCall("c-2", { name: "", arguments: {} }),
			wireCall("c-3", { name: 7, arguments: {} }),
			wireCall("c-4", { name: "mcp_docs_lookup", arguments: "query=cache" }),
			wireCall("c-5", { name: "mcp_docs_lookup", arguments: ["cache"] }),
			directCall("read", { path: "a.ts" }),
		];
		const message = assistant(undecodable);

		const decoded = decodeToolProxyMessage(message, PROXY);

		expect(decoded).toBe(message);
	});

	it("round-trips: encoding a decoded call reproduces the wire call exactly", () => {
		const wire = assistant([
			wireCall("c-1", { name: "mcp_docs_lookup", arguments: { query: "cache", limit: 3 } }, "sig-9"),
			wireCall("c-2", { name: "image_generate", arguments: {} }),
		]);

		const decoded = decodeToolProxyMessage(wire, PROXY);
		const replayed = encodeToolProxy({ messages: [user("go"), decoded] }, PROXY).messages[1];

		expect(JSON.stringify(replayed)).toBe(JSON.stringify(wire));
	});
});

describe("decodeToolProxyStream", () => {
	it("decodes the call in the terminal message and the result", async () => {
		const final = assistant([wireCall("c-1", { name: "mcp_docs_lookup", arguments: { query: "cache" } })], "toolUse");
		const source = new AssistantMessageEventStream();
		source.push({ type: "start", partial: assistant([]) });
		source.push({ type: "done", reason: "toolUse", message: final });

		const decoded = decodeToolProxyStream(source, PROXY);
		const events = await collect(decoded);

		expect(events.map(({ type }) => type)).toEqual(["start", "done"]);
		const done = events.at(-1);
		expect(done?.type === "done" && done.message.content[0]).toMatchObject({
			name: "mcp_docs_lookup",
			arguments: { query: "cache" },
			proxied: true,
		});
		await expect(decoded.result()).resolves.toMatchObject({ content: [{ name: "mcp_docs_lookup", proxied: true }] });
	});

	it("decodes each partial and the finished call while the call is streamed", async () => {
		const wire = (args: Record<string, unknown>) => assistant([wireCall("c-1", args)], "toolUse");
		const finished = wireCall("c-1", { name: "mcp_docs_lookup", arguments: { query: "cache" } });
		const source = new AssistantMessageEventStream();
		source.push({ type: "toolcall_start", contentIndex: 0, partial: wire({}) });
		source.push({
			type: "toolcall_delta",
			contentIndex: 0,
			delta: '{"name":"mcp_do',
			partial: wire({ name: "mcp_do" }),
		});
		source.push({
			type: "toolcall_delta",
			contentIndex: 0,
			delta: 'cs_lookup","arguments":{"que',
			partial: wire({ name: "mcp_docs_lookup", arguments: {} }),
		});
		source.push({ type: "toolcall_end", contentIndex: 0, toolCall: finished, partial: wire(finished.arguments) });
		source.push({ type: "done", reason: "toolUse", message: wire(finished.arguments) });

		const events = await collect(decodeToolProxyStream(source, PROXY));

		const callNames = events.map((event) => {
			if (event.type === "done") return event.message.content[0];
			return "partial" in event ? event.partial.content[0] : undefined;
		});
		// A half-typed name stays the proxy's until another key follows it.
		expect(callNames.map((call) => (call?.type === "toolCall" ? call.name : undefined))).toEqual([
			"call_tool",
			"call_tool",
			"mcp_docs_lookup",
			"mcp_docs_lookup",
			"mcp_docs_lookup",
		]);
		const end = events[3];
		expect(end?.type === "toolcall_end" && end.toolCall).toEqual({
			type: "toolCall",
			id: "c-1",
			name: "mcp_docs_lookup",
			arguments: { query: "cache" },
			proxied: true,
		});
	});

	it("passes text and an undecodable call through unchanged", async () => {
		const message = assistant([{ type: "text", text: "hi" }, wireCall("c-1", { name: "" })], "toolUse");
		const source = new AssistantMessageEventStream();
		source.push({ type: "text_end", contentIndex: 0, content: "hi", partial: message });
		source.push({ type: "done", reason: "toolUse", message });

		const events = await collect(decodeToolProxyStream(source, PROXY));

		expect(events[0]).toMatchObject({ partial: message });
		expect((events[0] as { partial: AssistantMessage }).partial).toBe(message);
		expect((events[1] as { message: AssistantMessage }).message).toBe(message);
	});

	it("forwards a provider error event and decodes its message", async () => {
		const failed = {
			...assistant([wireCall("c-1", { name: "mcp_docs_lookup", arguments: {} })], "error"),
			errorMessage: "boom",
		};
		const source = new AssistantMessageEventStream();
		source.push({ type: "error", reason: "error", error: failed });

		const decoded = decodeToolProxyStream(source, PROXY);
		const events = await collect(decoded);

		expect(events).toHaveLength(1);
		expect(events[0]?.type === "error" && events[0].error.content[0]).toMatchObject({ proxied: true });
		await expect(decoded.result()).resolves.toMatchObject({ errorMessage: "boom" });
	});

	it("fails the decoded stream when the source throws", async () => {
		const failure = new Error("connection reset");
		async function* broken(): AsyncGenerator<AssistantMessageEvent> {
			yield { type: "start", partial: assistant([]) };
			throw failure;
		}

		const decoded = decodeToolProxyStream(broken(), PROXY);

		await expect(collect(decoded)).rejects.toBe(failure);
		await expect(decoded.result()).rejects.toBe(failure);
	});

	it("fails the decoded stream when the source ends without a terminal event", async () => {
		async function* truncated(): AsyncGenerator<AssistantMessageEvent> {
			yield { type: "start", partial: assistant([]) };
		}

		const decoded = decodeToolProxyStream(truncated(), PROXY);

		await expect(decoded.result()).rejects.toMatchObject({ code: "AI_STREAM_PROTOCOL_FAILED" });
	});
});

async function collect<T>(stream: AsyncIterable<T>): Promise<T[]> {
	const events: T[] = [];
	for await (const event of stream) events.push(event);
	return events;
}

function tool(name: string) {
	return { name, description: `${name} tool`, parameters: { type: "object", properties: {} } } as never;
}

function user(text: string): UserMessage {
	return { role: "user", content: text, timestamp: 1 };
}

function wireCall(id: string, args: Record<string, unknown>, thoughtSignature?: string): ToolCall {
	return {
		type: "toolCall",
		id,
		name: "call_tool",
		arguments: args,
		...(thoughtSignature === undefined ? {} : { thoughtSignature }),
	};
}

function directCall(name: string, args: Record<string, unknown>, id = `c-${name}`): ToolCall {
	return { type: "toolCall", id, name, arguments: args };
}

function proxiedCall(id: string, name: string, args: Record<string, unknown>, thoughtSignature?: string): ToolCall {
	return {
		type: "toolCall",
		id,
		name,
		arguments: args,
		proxied: true,
		...(thoughtSignature === undefined ? {} : { thoughtSignature }),
	};
}

function toolResult(toolCallId: string, toolName: string): ToolResultMessage {
	return {
		role: "toolResult",
		toolCallId,
		toolName,
		content: [{ type: "text", text: "ok" }],
		isError: false,
		timestamp: 3,
	};
}

function assistant(
	content: AssistantMessage["content"],
	stopReason: AssistantMessage["stopReason"] = "stop",
): AssistantMessage {
	return {
		role: "assistant",
		content,
		api: "openai-responses",
		provider: "test",
		model: "recorded-model",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		timestamp: 2,
	};
}
