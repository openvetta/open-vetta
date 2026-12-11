import {
	type CodemodeError,
	type CodemodeResult,
	CodemodeSandbox,
	type CodemodeTool,
	loadQuickJSWasm,
} from "@earendil-works/pi-codemode";
import { DISCOVERY_GLOBALS, type DiscoveryCatalog, discover } from "@earendil-works/pi-codemode/discovery";
import { type Static, Type } from "@sinclair/typebox";
import type { AgentMessage } from "@vetta/agent-core";
import { type ImageContent, type TextContent, validateToolArguments } from "@vetta/ai";
import type { RuntimeToolDefinition, RuntimeToolExecutionRequest, RuntimeToolResult } from "@vetta/runtime-core/kernel";
import { estimateTokens } from "../../compaction/token-policy.js";
import { CODING_AGENT_MODEL_TOOL_ORDER } from "../../tool-policy/model-tool-order.js";
import { renderCodemodeResult } from "./codemode-result.js";
import {
	CODEMODE_TOOL_NAME,
	type CodemodeCallRecord,
	type CodemodeLevel,
	type CodemodeSandboxAssets,
	type CodemodeToolDetails,
} from "./contracts.js";
import { CODEMODE_WORKER_ADMISSION, type WorkerAdmission, type WorkerSlot } from "./worker-admission.js";

const CODEMODE_TIMEOUT_MS = 300_000;
const CODEMODE_MEMORY_LIMIT_BYTES = 256 * 1024 * 1024;
const SUMMARY_MAX_CHARS = 200;
const INPUT_PREVIEW_MAX_CHARS = 300;

const codemodeSchema = Type.Object({
	description: Type.Optional(
		Type.String({
			description: "Brief user-facing reason for this tool call (max 100 chars).",
			maxLength: 100,
		}),
	),
	code: Type.String({
		description: "The raw body of an async JavaScript function. Not JSON, no code fence.",
	}),
});

export type CodemodeInput = Static<typeof codemodeSchema>;

export const CODEMODE_DESCRIPTION = `Run JavaScript in a sandbox to chain several tool calls and send back only what you need. The input is the raw body of an async function: \`await\` and \`return\` work, and it is not JSON or a code fence.

Call tools as \`await tools.<identifier>(args)\`. This reaches every tool you are offered and every tool in the "Deferred tools" list, without loading it first. The identifier is the tool name with each character that is not valid in an identifier replaced by \`_\`. Calls resolve to the tool's text, or to a content array when the tool returns images, and reject when the tool fails, so use \`Promise.allSettled\` when one failure should not stop the rest.

Look up a signature before the first use: \`return await api("tool_name")\` for one tool, or \`return await api({ query: "what you want to do" })\` to search.

Only \`text(value)\`, \`console.log()\` and the \`return\` value come back to you. Read, loop, filter, join and count inside the script instead of printing raw results. \`image(block)\` returns an image.

There is no file system, network, timer, \`require\` or \`import\`; tools are the only way out. Tool calls are real. If the script fails halfway, the calls that already finished are not undone.`;

/** Appended at the `prefer` level. Fixed text, so the prompt cache rebuilds once after a switch and then hits. */
export const CODEMODE_PREFER_GUIDANCE = `Prefer this tool over stepping through tools one call at a time. Once a search, listing or command hands you several files, matches or items to go through, write one script that loops over them and returns only what you need, instead of reading or running them one by one. Do the same for three or more independent lookups you already know you will make. Call a tool directly for a single lookup, and for edits and writes the user should review.`;

export type CodemodeOfferedLevel = Exclude<CodemodeLevel, "off">;

export function codemodeDescription(level: CodemodeOfferedLevel): string {
	return level === "prefer" ? `${CODEMODE_DESCRIPTION}\n\n${CODEMODE_PREFER_GUIDANCE}` : CODEMODE_DESCRIPTION;
}

export interface CodemodeToolOptions {
	/** `auto` lists the tool with the neutral description; `prefer` adds guidance to script multi-step work. */
	readonly level: CodemodeOfferedLevel;
	/** The tools a script may call: already wrapped by the turn's interception pipeline. */
	readonly callable: ReadonlyMap<string, RuntimeToolDefinition>;
	readonly assets?: CodemodeSandboxAssets;
	/** Defaults to the process-wide limit of two live workers. */
	readonly admission?: WorkerAdmission;
}

export function createCodemodeTool(options: CodemodeToolOptions): RuntimeToolDefinition<CodemodeInput> {
	return {
		name: CODEMODE_TOOL_NAME,
		label: "Code Mode",
		description: codemodeDescription(options.level),
		inputSchema: codemodeSchema,
		modelOrder: CODING_AGENT_MODEL_TOOL_ORDER.codemode,
		execute: (request) => executeCodemode(request, options),
	};
}

async function executeCodemode(
	request: RuntimeToolExecutionRequest<CodemodeInput>,
	options: CodemodeToolOptions,
): Promise<RuntimeToolResult> {
	const startedAt = Date.now();
	const calls: CodemodeCallRecord[] = [];
	let slot: WorkerSlot | undefined;
	let workerStarted = false;
	let sandbox: CodemodeSandbox | undefined;
	let result: CodemodeResult;
	try {
		slot = await (options.admission ?? CODEMODE_WORKER_ADMISSION).reserve(request.signal);
		const reserved = slot;
		const callable = [...options.callable.values()];
		sandbox = new CodemodeSandbox({
			tools: callable.map((tool) => createNestedTool(tool, request, calls)),
			globals: createDiscoveryGlobals(createCatalog(callable)),
			timeoutMs: CODEMODE_TIMEOUT_MS,
			memoryLimitBytes: CODEMODE_MEMORY_LIMIT_BYTES,
			...(options.assets
				? { wasm: loadQuickJSWasm(options.assets.wasmPath), workerUrl: options.assets.workerUrl }
				: {}),
			acquireWorker: () => {
				workerStarted = true;
				return () => reserved.release();
			},
		});
		result = await sandbox.execute(request.input.code, { signal: request.signal });
	} catch (error) {
		result = { ok: false, error: toSandboxError(request.signal, error), output: [], calls: [] };
	} finally {
		if (!workerStarted) slot?.release();
		await sandbox?.close();
	}
	const rendered = renderCodemodeResult(result);
	const details: CodemodeToolDetails = {
		kind: "codemode",
		calls,
		durationMs: Date.now() - startedAt,
		tokens: {
			returned: estimateContentTokens(rendered.content),
			script: estimateContentTokens([{ type: "text", text: request.input.code }]),
		},
		...(result.ok ? {} : { error: { kind: result.error.kind, message: result.error.message } }),
	};
	return { content: rendered.content, details, isError: rendered.isError };
}

function toSandboxError(signal: AbortSignal, error: unknown): CodemodeError {
	if (signal.aborted) return { kind: "aborted", message: "The tool call was aborted." };
	return { kind: "sandbox", message: error instanceof Error ? error.message : String(error) };
}

/** One sandbox tool per callable tool; it validates and runs like a call the model made itself. */
function createNestedTool(
	tool: RuntimeToolDefinition,
	parent: RuntimeToolExecutionRequest<CodemodeInput>,
	calls: CodemodeCallRecord[],
): CodemodeTool {
	return {
		name: tool.name,
		description: tool.description,
		inputSchema: tool.inputSchema,
		async execute(args, { signal }) {
			const index = calls.length;
			const startedAt = Date.now();
			const inputPreview = previewInput(args);
			const record = (
				status: CodemodeCallRecord["status"],
				text: string,
				content: readonly (TextContent | ImageContent)[] = [{ type: "text", text }],
			) => {
				calls[index] = {
					toolName: tool.name,
					inputPreview,
					status,
					durationMs: Date.now() - startedAt,
					summary: text.slice(0, SUMMARY_MAX_CHARS),
					resultTokens: estimateContentTokens(content),
				};
			};
			// Reserve the slot now so records stay in call order when calls overlap.
			calls.push({
				toolName: tool.name,
				inputPreview,
				status: "error",
				durationMs: 0,
				summary: "",
				resultTokens: 0,
			});
			parent.reportPhase?.(`Running ${tool.name}`);
			try {
				const result = await tool.execute({
					sessionId: parent.sessionId,
					turnId: parent.turnId,
					toolCallId: `${parent.toolCallId}#${index + 1}`,
					input: validateNestedInput(tool, args),
					messages: parent.messages,
					signal,
				});
				const text = joinText(result.content);
				if (result.isError) throw new Error(text);
				record("ok", text || "(image)", result.content);
				return result.content.some((block) => block.type === "image") ? result.content : text;
			} catch (error) {
				record("error", error instanceof Error ? error.message : String(error));
				throw error;
			}
		},
	};
}

function previewInput(args: unknown): string {
	const json = JSON.stringify(args ?? {}) ?? "";
	return json.length > INPUT_PREVIEW_MAX_CHARS ? `${json.slice(0, INPUT_PREVIEW_MAX_CHARS)}…` : json;
}

function validateNestedInput(tool: RuntimeToolDefinition, args: unknown): Readonly<Record<string, unknown>> {
	const input = args ?? {};
	if (typeof input !== "object" || Array.isArray(input)) {
		throw new Error(`Tool "${tool.name}" takes an object as its argument.`);
	}
	if (tool.validateInput) return tool.validateInput(input as Record<string, unknown>);
	return validateToolArguments(
		{ name: tool.name, description: tool.description, parameters: Type.Unsafe({ ...tool.inputSchema }) },
		{ type: "toolCall", id: "codemode-validation", name: tool.name, arguments: input as Record<string, unknown> },
	);
}

function estimateContentTokens(content: readonly (TextContent | ImageContent)[]): number {
	return estimateTokens({ role: "toolResult", content: [...content] } as unknown as AgentMessage);
}

function joinText(content: readonly (TextContent | ImageContent)[]): string {
	return content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
}

const MCP_NAME = /^(mcp__.+?)__.+$/;

function createCatalog(tools: readonly RuntimeToolDefinition[]): DiscoveryCatalog {
	const namespaces = new Set<string>();
	const entries = tools.map((tool) => {
		const namespace = MCP_NAME.exec(tool.name)?.[1];
		if (namespace) namespaces.add(namespace);
		return {
			name: tool.name,
			description: tool.description,
			inputSchema: tool.inputSchema,
			...(namespace ? { namespace } : {}),
		};
	});
	return { tools: entries, namespaces: [...namespaces].map((name) => ({ name })) };
}

function createDiscoveryGlobals(catalog: DiscoveryCatalog): CodemodeTool[] {
	return DISCOVERY_GLOBALS.map((name) => ({
		name,
		spread: true,
		execute: (args) => discover(catalog, name, args as unknown[]),
	}));
}
