import type { ContextCompositionSectionInput } from "@vetta/runtime-core";
import type {
	InstructionBlock,
	ModelCallFrame,
	ModelCallFrameComposer,
	ModelCallFrameCompositionContext,
	RuntimeSnapshotAcquireContext,
	RuntimeToolDefinition,
} from "@vetta/runtime-core/kernel";
import type { RuntimeToolProjectionPipeline } from "@vetta/runtime-tools";
import { filterAgentTools } from "../agent-configuration/resource-selection.js";
import {
	CODEMODE_TOOL_NAME,
	type CodemodeLevel,
	type CodemodeSandboxAssets,
	createCodemodeTool,
} from "../features/codemode/index.js";
import type {
	CodingAgentPluginMcpToolComposer,
	CodingAgentSystemPromptOptionsResolver,
	CodingAgentToolActivation,
	CodingAgentToolDisclosurePort,
} from "../runtime-contracts/index.js";
import { TOOL_SEARCH_TOOL_NAME } from "../tool-policy/disclosure/tool-search-name.js";
import { createCodingAgentToolProjectionPipeline } from "../tool-policy/tool-projection-policy.js";
import type {
	AgentPluginRuntimeConfig,
	AgentPluginTurnHandlerLease,
	AgentPluginTurnHandlerLeaseProvider,
} from "./plugin-runtime.js";
import { compileSystemPromptDraft, type SystemPromptDiagnostics, type SystemPromptDraft } from "./prompt-document.js";
import { type BuildSystemPromptOptions, buildSystemPromptDraft } from "./system-prompt-policy.js";

export type CodingAgentSystemPromptOptions = Omit<BuildSystemPromptOptions, "selectedTools">;

export type {
	CodingAgentModelCallPromptContext,
	CodingAgentSystemPromptOptionsResolver,
} from "../runtime-contracts/index.js";

export interface CodingAgentModelCallFrameComposerOptions {
	readonly promptCacheKey?: string;
	readonly resolveSystemPromptOptions: CodingAgentSystemPromptOptionsResolver;
	readonly bindSystemPromptOptions?: (
		context: RuntimeSnapshotAcquireContext,
	) => Promise<CodingAgentSystemPromptOptionsResolver> | CodingAgentSystemPromptOptionsResolver;
	readonly readAvailableTools?: () => ReadonlyMap<string, RuntimeToolDefinition>;
	readonly allowsTool?: (name: string) => boolean;
	readonly bindToolSelection?: () => (name: string) => boolean;
	readonly readActiveToolNamesOverride?: () => readonly string[] | undefined;
	readonly pluginMcpRuntime?: CodingAgentPluginMcpToolComposer;
	readonly readAgentMode?: () => string | undefined;
	/** Decides which eligible tools are sent in full and which only appear in the deferred index. */
	readonly toolDisclosure?: CodingAgentToolDisclosurePort;
	/** Experimental: how the `codemode` tool is offered. Read on every model call; absent means `off`. */
	readonly readCodemodeLevel?: () => CodemodeLevel;
	readonly codemodeSandboxAssets?: CodemodeSandboxAssets;
	readonly pluginRunOrchestrator?: CodingAgentModelCallPluginRunPort;
	readonly pluginToolRuntime?: CodingAgentModelCallPluginToolPort;
	readonly readAgentPlugins?: () => AgentPluginRuntimeConfig | undefined;
	readonly pluginHandlerLeaseProvider?: AgentPluginTurnHandlerLeaseProvider;
	/** 系统提示词额外公布、但不加入可执行 Tool Frame 的既有宿主工具名称。 */
	readonly systemPromptAdvertisedToolNames?: readonly string[];
	/** Product-owned projection of the final Tool surface; captured once per Turn. */
	readonly toolProjectionPipeline?: RuntimeToolProjectionPipeline;
	readonly wrapTools?: CodingAgentModelCallToolWrapper;
	readonly bindToolWrapper?: (context: RuntimeSnapshotAcquireContext) => {
		readonly wrapTools: CodingAgentModelCallToolWrapper;
		release(): Promise<void> | void;
	};
	readonly extensionEvents?: CodingAgentModelCallExtensionEvents;
	readonly extensionToolRuntime?: CodingAgentModelCallExtensionToolPort;
	readonly resolveExtensionToolActivation?: (context: ModelCallFrameCompositionContext) => CodingAgentToolActivation;
	readonly bindExtensionToolActivation?: (
		context: RuntimeSnapshotAcquireContext,
	) => (context: ModelCallFrameCompositionContext) => CodingAgentToolActivation;
	readonly onPromptDiagnostics?: (diagnostics: SystemPromptDiagnostics) => void;
	readonly reportActiveToolNames?: (activeToolNames: readonly string[]) => Promise<void> | void;
	readonly releaseTurnBinding?: () => Promise<void> | void;
}

export interface CodingAgentModelCallToolSurface {
	readonly frame: ModelCallFrame;
	readonly availableTools: ReadonlyMap<string, RuntimeToolDefinition>;
}

export interface CodingAgentModelCallExtensionEvents {
	recordSystemPrompt(systemPrompt: string): void;
}

export interface CodingAgentModelCallExtensionToolPort {
	bindForTurn?(context: RuntimeSnapshotAcquireContext): CodingAgentModelCallExtensionToolPort;
	releaseTurnBinding?(): Promise<void> | void;
	compose(
		context: ModelCallFrameCompositionContext,
		baseAvailableTools: ReadonlyMap<string, RuntimeToolDefinition>,
		activation: CodingAgentToolActivation,
	): CodingAgentModelCallToolSurface;
	contributePrompt?(
		draft: SystemPromptDraft,
		input: { readonly sessionId: string; readonly activeToolNames: readonly string[] },
	): SystemPromptDraft;
}

export interface CodingAgentModelCallPluginToolPort {
	bindForTurn?(context: RuntimeSnapshotAcquireContext): CodingAgentModelCallPluginToolPort;
	compose(
		context: ModelCallFrameCompositionContext,
		baseAvailableTools: ReadonlyMap<string, RuntimeToolDefinition>,
	): CodingAgentModelCallToolSurface;
}

export interface CodingAgentModelCallPluginRunPort {
	bindForTurn?(context: RuntimeSnapshotAcquireContext): CodingAgentModelCallPluginRunPort;
	compose(input: {
		readonly context: ModelCallFrameCompositionContext;
		readonly availableTools: ReadonlyMap<string, RuntimeToolDefinition>;
		readonly createDraft: (activeToolNames: readonly string[]) => SystemPromptDraft;
	}): Promise<{
		readonly draft: SystemPromptDraft;
		readonly tools: ReadonlyMap<string, RuntimeToolDefinition>;
	}>;
}

export type CodingAgentModelCallToolWrapper = (
	tools: ReadonlyMap<string, RuntimeToolDefinition>,
	context: ModelCallFrameCompositionContext,
) => ReadonlyMap<string, RuntimeToolDefinition>;

/**
 * 在 Coding Agent 产品边界内把调用级资源编译成最终系统提示词。
 *
 * Runtime Core 只看到最终 InstructionBlock；Legacy 的 Prompt block、Plugin 静态操作、
 * Skill、Mode 与 Persona 等产品语义继续由既有结构化 Prompt 编译器解释。
 */
export class CodingAgentModelCallFrameComposer implements ModelCallFrameComposer {
	private readonly options: CodingAgentModelCallFrameComposerOptions;

	constructor(options: CodingAgentModelCallFrameComposerOptions) {
		this.options = {
			...options,
			toolProjectionPipeline: options.toolProjectionPipeline ?? createCodingAgentToolProjectionPipeline(),
		};
	}

	async bindForTurn(context: RuntimeSnapshotAcquireContext): Promise<ModelCallFrameComposer> {
		const allowsTool = this.options.bindToolSelection?.() ?? this.options.allowsTool;
		context.signal.throwIfAborted();
		let toolProjectionPipeline: RuntimeToolProjectionPipeline | undefined;
		let pluginMcpRuntime: CodingAgentPluginMcpToolComposer | undefined;
		let extensionToolRuntime: CodingAgentModelCallExtensionToolPort | undefined;
		let boundToolWrapper:
			| { readonly wrapTools: CodingAgentModelCallToolWrapper; release(): Promise<void> | void }
			| undefined;
		let pluginHandlerLease: AgentPluginTurnHandlerLease | undefined;
		try {
			toolProjectionPipeline = await this.options.toolProjectionPipeline?.bindForTurn(context);
			const agentPlugins = this.options.readAgentPlugins?.();
			const pluginHandlerLeaseResult = this.options.pluginHandlerLeaseProvider?.bindForTurn(agentPlugins, {
				sessionId: context.sessionId,
				turnId: context.operationId,
				signal: context.signal,
			});
			const availableTools = this.options.readAvailableTools
				? new Map(this.options.readAvailableTools())
				: undefined;
			const activeToolNamesOverride = this.options.readActiveToolNamesOverride?.();
			const agentMode = this.options.readAgentMode?.();
			pluginMcpRuntime = this.options.pluginMcpRuntime?.bindForTurn?.(context) ?? this.options.pluginMcpRuntime;
			extensionToolRuntime =
				this.options.extensionToolRuntime?.bindForTurn?.(context) ?? this.options.extensionToolRuntime;
			boundToolWrapper = this.options.bindToolWrapper?.(context);
			const pluginRunOrchestrator =
				this.options.pluginRunOrchestrator?.bindForTurn?.(context) ?? this.options.pluginRunOrchestrator;
			const pluginToolRuntime =
				this.options.pluginToolRuntime?.bindForTurn?.(context) ?? this.options.pluginToolRuntime;
			const resolveExtensionToolActivation =
				this.options.bindExtensionToolActivation?.(context) ?? this.options.resolveExtensionToolActivation;
			const resolveSystemPromptOptions =
				(await this.options.bindSystemPromptOptions?.(context)) ?? this.options.resolveSystemPromptOptions;
			pluginHandlerLease = await pluginHandlerLeaseResult;
			context.signal.throwIfAborted();
			return new CodingAgentModelCallFrameComposer({
				...this.options,
				allowsTool,
				bindToolSelection: undefined,
				pluginRunOrchestrator,
				pluginToolRuntime,
				pluginMcpRuntime,
				extensionToolRuntime,
				resolveExtensionToolActivation,
				resolveSystemPromptOptions,
				readAvailableTools: availableTools ? () => availableTools : undefined,
				readActiveToolNamesOverride: () => activeToolNamesOverride,
				readAgentMode: () => agentMode,
				wrapTools: boundToolWrapper?.wrapTools ?? this.options.wrapTools,
				toolProjectionPipeline,
				releaseTurnBinding: () =>
					releaseTurnBindings(
						pluginMcpRuntime,
						pluginHandlerLease,
						extensionToolRuntime,
						boundToolWrapper,
						toolProjectionPipeline,
					),
			});
		} catch (error) {
			await Promise.allSettled([
				pluginMcpRuntime?.releaseTurnBinding?.(),
				pluginHandlerLease?.release(),
				extensionToolRuntime?.releaseTurnBinding?.(),
				boundToolWrapper?.release(),
				toolProjectionPipeline?.releaseTurnBinding(),
			]);
			throw error;
		}
	}

	releaseTurnBinding(): Promise<void> | void {
		return this.options.releaseTurnBinding?.();
	}

	async compose(context: ModelCallFrameCompositionContext): Promise<ModelCallFrame> {
		const prepared = await this.prepare(context);
		const pluginFrame = await this.options.pluginRunOrchestrator?.compose({
			context: prepared.effectiveContext,
			availableTools: prepared.availableTools,
			createDraft: prepared.createDraft,
		});
		const draft = prepared.override
			? prepared.createDraft(prepared.activeToolNames)
			: (pluginFrame?.draft ?? prepared.createDraft(prepared.activeToolNames));
		const selectedTools = filterAgentTools(
			prepared.override
				? new Map(
						prepared.activeToolNames.flatMap((toolName) =>
							prepared.availableTools.get(toolName) ? [[toolName, prepared.availableTools.get(toolName)!]] : [],
						),
					)
				: (pluginFrame?.tools ?? prepared.effectiveContext.frame.tools),
			this.options.allowsTool,
		);
		const compiledPrompt = compileSystemPromptDraft(draft);
		this.options.onPromptDiagnostics?.(compiledPrompt.diagnostics);
		const systemPrompt = compiledPrompt.content;
		this.options.extensionEvents?.recordSystemPrompt(systemPrompt);
		const disclosure = this.options.toolDisclosure;
		const partition = disclosure?.partition({
			activation: prepared.activation,
			eligible: selectedTools,
		});
		// Late tools run through the same projection, wrapper and gates as listed ones; only the request leaves them out.
		const orderedTools = orderModelTools(
			this.withCodemode(
				partition ? new Map([...partition.listed, ...partition.late]) : selectedTools,
				selectedTools,
				prepared,
			),
		);
		const projectedTools =
			this.options.toolProjectionPipeline?.projectTools(orderedTools, prepared.effectiveContext) ?? orderedTools;
		const surface = this.options.wrapTools?.(projectedTools, prepared.effectiveContext) ?? projectedTools;
		// Without a proxy nothing is late, so nothing can be announced and the tools stay as they are.
		const announce = (map: ReadonlyMap<string, RuntimeToolDefinition>) =>
			partition?.proxy ? (disclosure?.withLoadAnnouncements(map, selectedTools) ?? map) : map;
		const lateTools = partition ? onlyNames(surface, partition.late) : [];
		const tools = announce(partition ? withoutNames(surface, partition.late) : surface);
		try {
			// Late tools are callable like listed ones, so the state reports them although the request does not.
			await this.options.reportActiveToolNames?.([...tools.keys(), ...lateTools.map(([name]) => name)]);
		} catch {
			// Session observation delivery is non-critical and cannot change the admitted model-call frame.
		}
		// Stubs are not executions of the real tool, so they skip interception, hooks and plan gates.
		const unlistedTools = partition
			? announce(
					new Map([
						...lateTools,
						...partition.unlisted,
						...(partition.proxy ? [[partition.proxy.definition.name, partition.proxy.fallback] as const] : []),
					]),
				)
			: undefined;
		return {
			instructions: [
				{
					id: "coding-agent.system-prompt",
					content: systemPrompt,
					priority: 0,
				},
			],
			tools,
			...(unlistedTools && unlistedTools.size > 0 ? { unlistedTools } : {}),
			...(partition?.proxy ? { toolProxy: partition.proxy.definition } : {}),
			// 整段 Prompt 只落在这一个 InstructionBlock 里，因此编译期算出的切分点可以直接透传给 Provider。
			systemPromptStableLength: compiledPrompt.stableLength,
			promptCacheSystemPromptBlocks: compiledPrompt.promptCacheBlocks,
			...(this.options.promptCacheKey ? { promptCacheKey: this.options.promptCacheKey } : {}),
			contextCompositionSections: composeContextSections(draft, tools),
		};
	}

	/**
	 * Adds `codemode` to the listed tools. Scripts call every eligible tool, loaded or not, through the
	 * turn's wrapper, so they get the same gates and hooks as a call the model makes itself. The deferred
	 * index is built before this and never sees the tool; the prompt only learns the level, for the
	 * `prefer` guideline.
	 */
	private withCodemode(
		listed: ReadonlyMap<string, RuntimeToolDefinition>,
		eligible: ReadonlyMap<string, RuntimeToolDefinition>,
		prepared: PreparedModelCallFrame,
	): ReadonlyMap<string, RuntimeToolDefinition> {
		const level = this.offeredCodemodeLevel(prepared.activation, prepared.override);
		if (level === "off") return listed;
		const callable = new Map([...eligible].filter(([, tool]) => tool.presentsUi !== true));
		callable.delete(CODEMODE_TOOL_NAME);
		callable.delete(TOOL_SEARCH_TOOL_NAME);
		const wrapped = this.options.wrapTools?.(callable, prepared.effectiveContext) ?? callable;
		const codemode = createCodemodeTool({ level, callable: wrapped, assets: this.options.codemodeSandboxAssets });
		return new Map([...listed, [CODEMODE_TOOL_NAME, codemode]]);
	}

	/** The level this call offers codemode at; the prompt and the tool list read the same answer. */
	private offeredCodemodeLevel(
		activation: CodingAgentToolActivation,
		override: readonly string[] | undefined,
	): CodemodeLevel {
		const level = this.options.readCodemodeLevel?.() ?? "off";
		if (level === "off") return "off";
		// An explicit tool list is the caller's complete tool surface.
		if (activation.mode === "explicit" || override) return "off";
		if (this.options.allowsTool && !this.options.allowsTool(CODEMODE_TOOL_NAME)) return "off";
		return level;
	}

	/**
	 * 初始化 ExtensionContext.getSystemPrompt() 的同步基线。
	 *
	 * Legacy input 事件发生在 before_agent_start 之前，因此这里只编译基础 Prompt，
	 * 不运行可能产生调用级副作用的 Plugin orchestrator。
	 */
	async previewSystemPrompt(context: ModelCallFrameCompositionContext): Promise<string> {
		const prepared = await this.prepare(context);
		const compiledPrompt = compileSystemPromptDraft(prepared.createDraft(prepared.activeToolNames));
		this.options.onPromptDiagnostics?.(compiledPrompt.diagnostics);
		const systemPrompt = compiledPrompt.content;
		this.options.extensionEvents?.recordSystemPrompt(systemPrompt);
		return systemPrompt;
	}

	private async prepare(context: ModelCallFrameCompositionContext): Promise<PreparedModelCallFrame> {
		context.signal.throwIfAborted();
		const baseAvailableTools = new Map(this.options.readAvailableTools?.() ?? context.frame.tools);
		for (const [name, tool] of context.frame.tools) {
			baseAvailableTools.set(name, tool);
		}
		const activation = this.options.resolveExtensionToolActivation?.(context) ?? { mode: "scope" };
		const extensionToolSurface = this.options.extensionToolRuntime?.compose(context, baseAvailableTools, activation);
		const extensionContext: ModelCallFrameCompositionContext = extensionToolSurface
			? { ...context, frame: extensionToolSurface.frame }
			: context;
		const extensionAvailableTools = extensionToolSurface?.availableTools ?? baseAvailableTools;
		const pluginMcpSurface = this.options.pluginMcpRuntime?.compose(extensionContext, extensionAvailableTools, {
			isToolVisible: (toolName) => activation.mode !== "explicit" || activation.toolNames.includes(toolName),
		});
		const mcpContext: ModelCallFrameCompositionContext = pluginMcpSurface
			? { ...extensionContext, frame: pluginMcpSurface.frame }
			: extensionContext;
		const mcpAvailableTools = pluginMcpSurface?.availableTools ?? extensionAvailableTools;
		const pluginToolSurface = this.options.pluginToolRuntime?.compose(mcpContext, mcpAvailableTools);
		const pluginContext: ModelCallFrameCompositionContext = pluginToolSurface
			? { ...mcpContext, frame: pluginToolSurface.frame }
			: mcpContext;
		const availableTools = filterAgentTools(
			pluginToolSurface?.availableTools ?? mcpAvailableTools,
			this.options.allowsTool,
		);
		const effectiveContext = {
			...pluginContext,
			frame: {
				...pluginContext.frame,
				tools: filterAgentTools(pluginContext.frame.tools, this.options.allowsTool),
			},
		};
		const override = this.options.readActiveToolNamesOverride?.();
		const activeToolNames = override
			? override.filter((toolName) => availableTools.has(toolName))
			: [...effectiveContext.frame.tools.keys()];
		const promptOptions = await this.options.resolveSystemPromptOptions({
			...effectiveContext,
			activeToolNames,
		});
		context.signal.throwIfAborted();
		const createDraft = (selectedTools: readonly string[]): SystemPromptDraft => {
			const advertisedTools = [
				...new Set(
					[...selectedTools, ...(this.options.systemPromptAdvertisedToolNames ?? [])].filter(
						(name) => this.options.allowsTool?.(name) ?? true,
					),
				),
			];
			const draft = buildSystemPromptDraft({
				...promptOptions,
				selectedTools: orderModelToolNames(advertisedTools, availableTools),
				toolDescriptions: Object.fromEntries([...availableTools].map(([name, tool]) => [name, tool.description])),
				...this.describeDisclosedTools(selectedTools, availableTools, activation),
				codemodePreferred: this.offeredCodemodeLevel(activation, override) === "prefer",
			});
			appendFeatureInstructions(draft, effectiveContext.frame.instructions);
			return (
				this.options.extensionToolRuntime?.contributePrompt?.(draft, {
					sessionId: context.sessionId,
					activeToolNames: selectedTools,
				}) ?? draft
			);
		};
		return {
			effectiveContext,
			availableTools,
			activation,
			override,
			activeToolNames,
			createDraft,
		};
	}

	/**
	 * Progressive mode lists every deferred tool in the index block; full mode keeps the MCP section.
	 * Both derive from the eligible names alone, so loading a tool never changes the system prompt.
	 */
	private describeDisclosedTools(
		eligibleNames: readonly string[],
		availableTools: ReadonlyMap<string, RuntimeToolDefinition>,
		activation: CodingAgentToolActivation,
	): Pick<BuildSystemPromptOptions, "mcpTools" | "toolIndex"> {
		const disclosure = this.options.toolDisclosure;
		if (!disclosure) return {};
		const eligible = new Map(
			eligibleNames.flatMap((name) => {
				const tool = availableTools.get(name);
				return tool ? [[name, tool] as const] : [];
			}),
		);
		if (disclosure.resolveMode(activation) === "progressive") {
			const toolIndex = disclosure.partition({ activation, eligible }).index;
			return toolIndex.length > 0 ? { toolIndex } : {};
		}
		const mcpTools = disclosure
			.readMcpCatalog()
			.filter(({ name }) => eligible.has(name))
			.map(({ name, description }) => ({ name, description }));
		return mcpTools.length > 0 ? { mcpTools } : {};
	}
}

async function releaseTurnBindings(
	pluginMcpRuntime: CodingAgentPluginMcpToolComposer | undefined,
	pluginHandlerLease: AgentPluginTurnHandlerLease | undefined,
	extensionToolRuntime: CodingAgentModelCallExtensionToolPort | undefined,
	boundToolWrapper:
		| { readonly wrapTools: CodingAgentModelCallToolWrapper; release(): Promise<void> | void }
		| undefined,
	toolProjectionPipeline: RuntimeToolProjectionPipeline | undefined,
): Promise<void> {
	const results = await Promise.allSettled([
		pluginMcpRuntime?.releaseTurnBinding?.(),
		pluginHandlerLease?.release(),
		extensionToolRuntime?.releaseTurnBinding?.(),
		boundToolWrapper?.release(),
		toolProjectionPipeline?.releaseTurnBinding(),
	]);
	const errors = results
		.filter((result): result is PromiseRejectedResult => result.status === "rejected")
		.map(({ reason }) => reason);
	if (errors.length > 0) throw new AggregateError(errors, "Failed to release Plugin Turn resources");
}

function composeContextSections(
	draft: SystemPromptDraft,
	tools: ReadonlyMap<string, RuntimeToolDefinition>,
): readonly ContextCompositionSectionInput[] {
	const instructions = draft.blocks
		.filter((block) => block.enabled && block.content.length > 0)
		.sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id))
		.map(
			(block): ContextCompositionSectionInput => ({
				id: `instruction:${block.id}`,
				kind: "instruction",
				category: block.type,
				source: {
					owner:
						block.type === "skills" || block.type === "mcp" || block.source.kind === "plugin"
							? "extension"
							: "core",
					id: block.source.pluginId ?? block.id,
				},
				content: block.content,
			}),
		);
	const toolSchemas = [...tools.values()].map(
		(tool): ContextCompositionSectionInput => ({
			id: `tool:${tool.name}`,
			kind: "tool_schema",
			category: tool.contextCategory,
			source: tool.contextSource ?? { owner: "runtime", id: tool.name },
			content: JSON.stringify({
				name: tool.name,
				description: tool.description,
				inputSchema: tool.inputSchema,
			}),
		}),
	);
	return [...instructions, ...toolSchemas];
}

interface PreparedModelCallFrame {
	readonly effectiveContext: ModelCallFrameCompositionContext;
	readonly availableTools: ReadonlyMap<string, RuntimeToolDefinition>;
	readonly activation: CodingAgentToolActivation;
	readonly override: readonly string[] | undefined;
	readonly activeToolNames: readonly string[];
	readonly createDraft: (selectedTools: readonly string[]) => SystemPromptDraft;
}

function withoutNames(
	tools: ReadonlyMap<string, RuntimeToolDefinition>,
	names: ReadonlyMap<string, unknown>,
): ReadonlyMap<string, RuntimeToolDefinition> {
	return new Map([...tools].filter(([name]) => !names.has(name)));
}

function onlyNames(
	tools: ReadonlyMap<string, RuntimeToolDefinition>,
	names: ReadonlyMap<string, unknown>,
): Array<readonly [string, RuntimeToolDefinition]> {
	return [...tools].filter(([name]) => names.has(name));
}

function orderModelTools(
	tools: ReadonlyMap<string, RuntimeToolDefinition>,
): ReadonlyMap<string, RuntimeToolDefinition> {
	const entries = [...tools.entries()].map(([name, tool], sourceIndex) => ({ name, tool, sourceIndex }));
	entries.sort((left, right) => {
		const leftOrder = left.tool.modelOrder;
		const rightOrder = right.tool.modelOrder;
		if (leftOrder !== undefined && rightOrder !== undefined) return leftOrder - rightOrder;
		if (leftOrder !== undefined) return -1;
		if (rightOrder !== undefined) return 1;
		return left.sourceIndex - right.sourceIndex;
	});
	return new Map(entries.map(({ name, tool }) => [name, tool]));
}

function orderModelToolNames(
	names: readonly string[],
	availableTools: ReadonlyMap<string, RuntimeToolDefinition>,
): string[] {
	return [...names]
		.map((name, sourceIndex) => ({ name, sourceIndex, modelOrder: availableTools.get(name)?.modelOrder }))
		.sort((left, right) => {
			if (left.modelOrder !== undefined && right.modelOrder !== undefined) {
				return left.modelOrder - right.modelOrder;
			}
			if (left.modelOrder !== undefined) return -1;
			if (right.modelOrder !== undefined) return 1;
			return left.sourceIndex - right.sourceIndex;
		})
		.map(({ name }) => name);
}

function appendFeatureInstructions(draft: SystemPromptDraft, instructions: readonly InstructionBlock[]): void {
	const blockIds = new Set(draft.blocks.map(({ id }) => id));
	for (const instruction of instructions) {
		if (blockIds.has(instruction.id)) {
			throw new Error(`Duplicate Coding Agent system prompt block id: ${instruction.id}`);
		}
		blockIds.add(instruction.id);
		draft.blocks.push({
			id: instruction.id,
			type: "plugin",
			source: { kind: "plugin", pluginId: `feature:${instruction.id}` },
			content: instruction.content,
			priority: instruction.priority,
			enabled: instruction.content.length > 0,
			...(instruction.cacheability ? { cacheability: instruction.cacheability } : {}),
		});
	}
}
