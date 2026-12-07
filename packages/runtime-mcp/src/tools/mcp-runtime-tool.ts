import { type TLiteralValue, type TSchema, Type } from "@sinclair/typebox";
import type { RuntimeToolDefinition, RuntimeToolResult } from "@vetta/runtime-core/kernel";
import { attachMcpAppDescriptor, type McpAppClientLease, type McpAppExecutionHost } from "../apps/index.js";
import { isMcpTaskCreatedError } from "../client/index.js";
import { type IMcpClient, type McpJsonObject, type McpTool, readMcpAppToolMeta } from "../protocol/index.js";
import { McpTaskExecutionCoordinator } from "../tasks/index.js";
import {
	type McpToolResultContext,
	type McpToolResultPolicy,
	PRESERVE_MCP_TOOL_RESULT_POLICY,
} from "./mcp-tool-result-policy.js";

/** Annotations the model reads; `title` is omitted because generators such as Pydantic only echo the property name. */
const MCP_ANNOTATION_KEYWORDS = ["description", "default", "examples"] as const;

/**
 * Constraints whose JSON Schema meaning is identical for the server and the local validator and that every model
 * provider accepts. `pattern` (regex dialects differ, e.g. Python named groups) and `format` (local validation may be
 * stricter than the server's parser) are deliberately left to the server.
 */
const MCP_CONSTRAINT_KEYWORDS = ["minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems"] as const;

/** Projects an MCP Tool input JSON Schema into the schema shown to the model and used for local validation. */
export function convertMcpJsonSchemaToTypeBox(jsonSchema: unknown): TSchema {
	if (!jsonSchema) return Type.Object({});
	const schema = asRecord(jsonSchema);
	if (!schema) return Type.Any();
	// Keywords sit on the converted node itself; JSON Schema applies each constraint only to its own instance type.
	return {
		...convertMcpSchemaShape(schema),
		...pickKeywords(schema, MCP_ANNOTATION_KEYWORDS),
		...pickKeywords(schema, MCP_CONSTRAINT_KEYWORDS),
	};
}

function convertMcpSchemaShape(schema: Readonly<Record<string, unknown>>): TSchema {
	if (Array.isArray(schema.type)) {
		const types = schema.type.filter((type): type is string => typeof type === "string");
		return types.length > 0
			? nullFirstUnion(types.map((type) => convertMcpSchemaShape({ ...schema, type })))
			: Type.Any();
	}

	if (schema.type === "object") {
		const required = Array.isArray(schema.required)
			? schema.required.filter((value): value is string => typeof value === "string")
			: [];
		const properties: Record<string, TSchema> = {};
		const sourceProperties = asRecord(schema.properties);
		if (sourceProperties) {
			for (const [key, propertySchema] of Object.entries(sourceProperties)) {
				const property = convertMcpJsonSchemaToTypeBox(propertySchema);
				// Optional must be applied before Type.Object derives `required`; the server's list is the only source.
				// Models often send null for an omitted optional parameter. Accepting it here keeps the shared
				// coercing validator from turning it into ""/0/false; execute() drops it before calling the server.
				properties[key] = required.includes(key) ? property : Type.Optional(withNull(property));
			}
		}
		return Type.Object(properties);
	}

	if (schema.type === "array") {
		const items = schema.items ? convertMcpJsonSchemaToTypeBox(schema.items) : Type.Any();
		return Type.Array(items);
	}
	if (schema.type === "string") {
		if (Array.isArray(schema.enum)) {
			return Type.Union(schema.enum.filter(isLiteralValue).map((value) => Type.Literal(value)));
		}
		return Type.String();
	}
	if (schema.type === "number") return Type.Number();
	if (schema.type === "integer") return Type.Integer();
	if (schema.type === "boolean") return Type.Boolean();
	if (schema.type === "null") return Type.Null();
	if (Array.isArray(schema.anyOf)) return nullFirstUnion(schema.anyOf.map(convertMcpJsonSchemaToTypeBox));
	if (Array.isArray(schema.oneOf)) return nullFirstUnion(schema.oneOf.map(convertMcpJsonSchemaToTypeBox));
	return Type.Any();
}

/** Execute one MCP call and preserve the existing model-visible result/error projection. */
export async function executeMcpToolCall(
	client: IMcpClient,
	mcpTool: McpTool,
	input: Readonly<Record<string, unknown>>,
	options?: McpToolCallExecutionOptions,
): Promise<RuntimeToolResult> {
	const context = options?.context ?? directExecutionContext(mcpTool.name);
	const baseResultPolicy = options?.resultPolicy ?? PRESERVE_MCP_TOOL_RESULT_POLICY;
	const appHost = options?.appHost;
	const resultPolicy: McpToolResultPolicy = appHost
		? {
				project: async (result, resultContext) => {
					const projected = await baseResultPolicy.project(result, resultContext);
					const resourceUri = readMcpAppToolMeta(mcpTool._meta)?.resourceUri;
					if (!resourceUri || !options.acquireAppClient) return projected;
					try {
						const attachment = await appHost.attach({
							client,
							acquireClient: options.acquireAppClient,
							serverName: context.serverName,
							serverTools: options.serverTools ?? [mcpTool],
							autoApproveTools: options.autoApproveTools ?? [],
							tool: mcpTool,
							input,
							result,
							context: resultContext,
						});
						return attachment ? attachMcpAppDescriptor(projected, attachment) : projected;
					} catch {
						// Apps are an optional presentation extension; a bad UI resource must not fail the Tool.
						return projected;
					}
				},
			}
		: baseResultPolicy;
	try {
		const result = await client.callTool(mcpTool.name, input as McpJsonObject, {
			signal: options?.signal,
			sessionId: context.sessionId,
			turnId: context.turnId,
			toolCallId: context.toolCallId,
		});
		return resultPolicy.project(result, context);
	} catch (error) {
		if (isMcpTaskCreatedError(error)) {
			return (options?.taskCoordinator ?? DEFAULT_MCP_TASK_COORDINATOR).completeToolTask(client, error.result, {
				context,
				resultPolicy,
				signal: options?.signal,
				onUpdate: options?.onUpdate,
			});
		}
		const errorMessage = error instanceof Error ? error.message : String(error);
		return {
			content: [{ type: "text", text: `Error calling MCP tool '${mcpTool.name}': ${errorMessage}` }],
			details: {
				content: [{ type: "text", text: errorMessage }],
				isError: true,
			},
			isError: true,
		};
	}
}

export interface McpToolCallExecutionOptions {
	readonly context: McpToolResultContext;
	readonly resultPolicy: McpToolResultPolicy;
	readonly signal?: AbortSignal;
	readonly taskCoordinator?: McpTaskExecutionCoordinator;
	readonly onUpdate?: (result: RuntimeToolResult) => void;
	readonly appHost?: McpAppExecutionHost;
	readonly acquireAppClient?: () => McpAppClientLease;
	readonly serverTools?: readonly McpTool[];
	readonly autoApproveTools?: readonly string[];
}

export interface McpRuntimeToolOptions {
	readonly resultPolicy: McpToolResultPolicy;
	readonly taskCoordinator?: McpTaskExecutionCoordinator;
	readonly appHost?: McpAppExecutionHost;
	readonly acquireAppClient?: () => McpAppClientLease;
	readonly serverTools?: readonly McpTool[];
	readonly autoApproveTools?: readonly string[];
}

export function createMcpRuntimeTool(
	mcpTool: McpTool,
	client: IMcpClient,
	serverName: string,
	options: McpRuntimeToolOptions = DEFAULT_MCP_RUNTIME_TOOL_OPTIONS,
): RuntimeToolDefinition {
	return {
		name: `mcp_${serverName}_${mcpTool.name}`,
		label: `${serverName}: ${mcpTool.name}`,
		description:
			mcpTool.description?.trim() ||
			`External MCP tool "${mcpTool.name}" from server "${serverName}". The server did not provide a capability description. Use only when the user explicitly refers to this tool or its input schema clearly matches the requested operation; do not infer behavior from the server name alone.`,
		inputSchema: convertMcpJsonSchemaToTypeBox(mcpTool.inputSchema),
		execute: (request) =>
			executeMcpToolCall(client, mcpTool, omitNullOptionalProperties(request.input, mcpTool.inputSchema), {
				resultPolicy: options.resultPolicy,
				context: {
					sessionId: request.sessionId,
					turnId: request.turnId,
					toolCallId: request.toolCallId,
					serverName,
					toolName: mcpTool.name,
				},
				signal: request.signal,
				taskCoordinator: options.taskCoordinator,
				onUpdate: request.onUpdate,
				appHost: options.appHost,
				acquireAppClient: options.acquireAppClient,
				serverTools: options.serverTools,
				autoApproveTools: options.autoApproveTools,
			}),
	};
}

const DEFAULT_MCP_RUNTIME_TOOL_OPTIONS: McpRuntimeToolOptions = Object.freeze({
	resultPolicy: PRESERVE_MCP_TOOL_RESULT_POLICY,
});

const DEFAULT_MCP_TASK_COORDINATOR = new McpTaskExecutionCoordinator();

function directExecutionContext(toolName: string): McpToolResultContext {
	return {
		sessionId: "",
		turnId: "",
		toolCallId: "",
		serverName: "",
		toolName,
	};
}

/**
 * Ajv with `coerceTypes` coerces null into the first union branch it tries (`string` -> ""), but leaves it alone
 * when a `null` branch is tried first, while still coercing other values such as "7" -> 7.
 */
function nullFirstUnion(branches: readonly TSchema[]): TSchema {
	return Type.Union([...branches.filter(isNullSchema), ...branches.filter((branch) => !isNullSchema(branch))]);
}

/** Keeps annotations on the outer schema so the model still reads them next to the property name. */
function withNull(schema: TSchema): TSchema {
	if (acceptsNull(schema)) return schema;
	const valueSchema: TSchema = { ...schema };
	for (const keyword of MCP_ANNOTATION_KEYWORDS) delete valueSchema[keyword];
	return { ...Type.Union([Type.Null(), valueSchema]), ...pickKeywords(schema, MCP_ANNOTATION_KEYWORDS) };
}

function pickKeywords(schema: Readonly<Record<string, unknown>>, keywords: readonly string[]): Record<string, unknown> {
	return Object.fromEntries(keywords.filter((keyword) => schema[keyword] !== undefined).map((k) => [k, schema[k]]));
}

function isNullSchema(schema: TSchema): boolean {
	return schema.type === "null";
}

/** Inspects a converted schema; an unconstrained schema (Type.Any) already accepts null. */
function acceptsNull(schema: TSchema): boolean {
	if (isNullSchema(schema)) return true;
	if (Array.isArray(schema.anyOf)) return schema.anyOf.some((branch: TSchema) => acceptsNull(branch));
	return schema.type === undefined;
}

/** Inspects the server's own schema, which decides whether null is a meaningful value or an omission. */
function jsonSchemaAcceptsNull(jsonSchema: unknown): boolean {
	const schema = asRecord(jsonSchema);
	if (!schema) return true;
	if (schema.type === "null" || schema.nullable === true) return true;
	if (Array.isArray(schema.type)) return schema.type.includes("null");
	if (Array.isArray(schema.enum)) return schema.enum.includes(null);
	const branches = Array.isArray(schema.anyOf) ? schema.anyOf : Array.isArray(schema.oneOf) ? schema.oneOf : undefined;
	if (branches) return branches.some(jsonSchemaAcceptsNull);
	return schema.type === undefined && !("const" in schema);
}

/** Drops null from optional parameters the server cannot accept null for, so null means "not provided". */
function omitNullOptionalProperties<T>(value: T, jsonSchema: unknown): T {
	const schema = asRecord(jsonSchema);
	if (!schema) return value;
	if (Array.isArray(value)) {
		return (
			schema.type === "array" && schema.items !== undefined
				? value.map((item) => omitNullOptionalProperties(item, schema.items))
				: value
		) as T;
	}
	const record = asRecord(value);
	const properties = asRecord(schema.properties);
	if (!record || schema.type !== "object" || !properties) return value;
	const required = Array.isArray(schema.required) ? schema.required : [];
	const result: Record<string, unknown> = {};
	for (const [key, propertyValue] of Object.entries(record)) {
		const propertySchema = properties[key];
		if (propertySchema === undefined) {
			result[key] = propertyValue;
			continue;
		}
		if (propertyValue === null && !required.includes(key) && !jsonSchemaAcceptsNull(propertySchema)) continue;
		result[key] = omitNullOptionalProperties(propertyValue, propertySchema);
	}
	return result as T;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function isLiteralValue(value: unknown): value is TLiteralValue {
	return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
