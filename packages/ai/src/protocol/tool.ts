import type { TSchema } from "@sinclair/typebox";

export type JsonPrimitive = null | boolean | number | string;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export interface ToolCall {
	type: "toolCall";
	id: string;
	name: string;
	arguments: Record<string, unknown>;
	thoughtSignature?: string;
	/**
	 * The call reached the model's tool list through the session's tool proxy, so `name` and
	 * `arguments` are the real tool's. Replay it in that form: a request that keeps the proxy encodes
	 * it as a call to the proxy, which makes the history match what the model wrote.
	 */
	proxied?: true;
}

export interface Tool<TParameters extends TSchema = TSchema> {
	name: string;
	description: string;
	parameters: TParameters;
}
