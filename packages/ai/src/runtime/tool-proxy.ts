import { Type } from "@sinclair/typebox";
import type {
	AssistantMessage,
	AssistantMessageEvent,
	Context,
	Message,
	Tool,
	ToolCall,
	ToolResultMessage,
} from "../protocol/index.js";
import { AssistantMessageEventStream } from "../utils/event-stream.js";

/**
 * A tool the provider sees in place of every tool the product keeps out of the request's tool list.
 *
 * The proxy is only a wire encoding. A product marks a call `proxied` when the model reached its tool
 * through the proxy, keeps working with the real tool name, and lets this codec translate at the
 * provider boundary: `encodeToolProxy` before a request, `decodeToolProxyStream` on the response.
 */
export interface ToolProxy {
	/** The proxy's name on the wire. */
	readonly name: string;
	/** Shown to the model as the proxy tool's description. */
	readonly description: string;
}

/**
 * The context as the provider receives it: the proxy declared after every other tool, every
 * `proxied` call replayed as a call to the proxy, and the result of such a call named after it.
 * Messages the proxy does not touch are returned as they are.
 */
export function encodeToolProxy(context: Context, proxy: ToolProxy): Context {
	const tools = context.tools ?? [];
	if (tools.some(({ name }) => name === proxy.name)) {
		throw new Error(`Tool proxy name is already a tool in the request: ${proxy.name}`);
	}
	return { ...context, messages: encodeMessages(context.messages, proxy), tools: [...tools, createProxyTool(proxy)] };
}

/** Turns a call to the proxy back into a `proxied` call to the tool it names. Other calls stay as they are. */
export function decodeToolProxyMessage(message: AssistantMessage, proxy: ToolProxy): AssistantMessage {
	return decodeMessage(message, proxy, undefined);
}

/**
 * The response stream with every call to the proxy decoded, in each event's `partial` and
 * `toolCall` and in the terminal message. A call still being written decodes once its `name` is
 * complete, so the real name never shows up half typed.
 */
export function decodeToolProxyStream(
	source: AsyncIterable<AssistantMessageEvent>,
	proxy: ToolProxy,
): AssistantMessageEventStream {
	const target = new AssistantMessageEventStream();
	void (async () => {
		try {
			for await (const event of source) target.push(decodeEvent(event, proxy));
			// A source that stops without a terminal event fails the target the way an unproxied stream would.
			target.end();
		} catch (error) {
			target.fail(error);
		}
	})();
	return target;
}

function createProxyTool(proxy: ToolProxy): Tool {
	return {
		name: proxy.name,
		description: proxy.description,
		parameters: Type.Object(
			{
				name: Type.String({ description: "Exact name of the tool to call." }),
				arguments: Type.Object(
					{},
					{ additionalProperties: true, description: "Input for that tool, as its input schema defines it." },
				),
			},
			{ additionalProperties: false },
		),
	};
}

function encodeMessages(messages: Message[], proxy: ToolProxy): Message[] {
	let changed = false;
	// Results follow the assistant message that made their calls, so the ids that count are the latest message's.
	let proxiedCallIds: ReadonlySet<string> = new Set();
	const encoded = messages.map((message): Message => {
		if (message.role === "assistant") {
			const calls = message.content.filter(isProxiedCall);
			proxiedCallIds = new Set(calls.map(({ id }) => id));
			if (calls.length === 0) return message;
			changed = true;
			return { ...message, content: message.content.map((block) => encodeBlock(block, proxy)) };
		}
		if (message.role === "toolResult" && proxiedCallIds.has(message.toolCallId)) {
			changed = true;
			return { ...message, toolName: proxy.name } satisfies ToolResultMessage;
		}
		if (message.role === "user") proxiedCallIds = new Set();
		return message;
	});
	return changed ? encoded : messages;
}

function encodeBlock(
	block: AssistantMessage["content"][number],
	proxy: ToolProxy,
): AssistantMessage["content"][number] {
	if (!isProxiedCall(block)) return block;
	return {
		type: "toolCall",
		id: block.id,
		name: proxy.name,
		arguments: { name: block.name, arguments: block.arguments },
		...(block.thoughtSignature === undefined ? {} : { thoughtSignature: block.thoughtSignature }),
	};
}

function isProxiedCall(block: AssistantMessage["content"][number]): block is ToolCall & { proxied: true } {
	return block.type === "toolCall" && block.proxied === true;
}

function decodeEvent(event: AssistantMessageEvent, proxy: ToolProxy): AssistantMessageEvent {
	switch (event.type) {
		case "toolcall_start":
		case "toolcall_delta":
			return { ...event, partial: decodeMessage(event.partial, proxy, event.contentIndex) };
		case "toolcall_end": {
			const toolCall = decodeCall(event.toolCall, proxy, false);
			return { ...event, toolCall, partial: decodeMessage(event.partial, proxy, undefined) };
		}
		case "done":
			return { ...event, message: decodeMessage(event.message, proxy, undefined) };
		case "error":
			return { ...event, error: decodeMessage(event.error, proxy, undefined) };
		default:
			return { ...event, partial: decodeMessage(event.partial, proxy, undefined) };
	}
}

/** `streamingIndex` is the content block still being written; the others are complete. */
function decodeMessage(
	message: AssistantMessage,
	proxy: ToolProxy,
	streamingIndex: number | undefined,
): AssistantMessage {
	let changed = false;
	const content = message.content.map((block, index) => {
		if (block.type !== "toolCall") return block;
		const decoded = decodeCall(block, proxy, index === streamingIndex);
		if (decoded !== block) changed = true;
		return decoded;
	});
	return changed ? { ...message, content } : message;
}

function decodeCall(call: ToolCall, proxy: ToolProxy, streaming: boolean): ToolCall {
	if (call.name !== proxy.name) return call;
	const target = readProxyArguments(call.arguments, streaming);
	if (!target) return call;
	return {
		type: "toolCall",
		id: call.id,
		name: target.name,
		arguments: target.arguments,
		proxied: true,
		...(call.thoughtSignature === undefined ? {} : { thoughtSignature: call.thoughtSignature }),
	};
}

function readProxyArguments(
	args: unknown,
	streaming: boolean,
): { readonly name: string; readonly arguments: Record<string, unknown> } | undefined {
	if (!isPlainObject(args)) return undefined;
	const { name } = args;
	if (typeof name !== "string" || name.length === 0) return undefined;
	// A streamed string grows until its key is followed by another one.
	if (streaming && Object.keys(args).at(-1) === "name") return undefined;
	const input = args.arguments;
	if (input !== undefined && !isPlainObject(input)) return undefined;
	return { name, arguments: input ?? {} };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
