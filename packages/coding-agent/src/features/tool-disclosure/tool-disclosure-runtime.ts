import type {
	ConversationDocument,
	RuntimeDocumentParticipant,
	RuntimeDocumentParticipantContext,
} from "@vetta/runtime-core";
import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type { McpRuntimeToolDescriptor } from "@vetta/runtime-mcp";
import type { CodingAgentToolDisclosurePort } from "../../runtime-contracts/tool-disclosure.js";
import type { CodingAgentToolActivation } from "../../runtime-contracts/tool-runtime.js";
import { isAlwaysLoaded } from "../../tool-policy/disclosure/always-loaded-tools.js";
import type {
	ToolActivationLedger,
	ToolActivationSource,
	ToolDefinitionSummary,
	ToolDisclosureMode,
	ToolDisclosurePartition,
	ToolOrigin,
} from "../../tool-policy/disclosure/contracts.js";
import { renderLoadAnnouncement } from "../../tool-policy/disclosure/load-announcement.js";
import { resolveToolDisclosureMode } from "../../tool-policy/disclosure/mode.js";
import { partitionToolSurface, selectActiveToolNames } from "../../tool-policy/disclosure/partition.js";
import { resolveSkillActivation, type SkillActivationInput } from "../../tool-policy/disclosure/skill-activation.js";
import { compareIndexOrder } from "../../tool-policy/disclosure/tool-index.js";
import { createToolOriginResolver } from "../../tool-policy/disclosure/tool-origins.js";
import { replayToolActivations, TOOL_ACTIVATION_ENTRY_TYPE, type ToolActivationEntryData } from "./activation-entry.js";
import { ToolActivationSequence } from "./activation-ledger.js";
import { createToolProxyFallback } from "./tool-proxy-fallback.js";
import { createToolSearchTool } from "./tool-search-tool.js";
import { createUnlistedToolStub } from "./unlisted-tool-stub.js";

export interface CodingAgentToolDisclosureRuntimeOptions {
	/**
	 * The configured mode, read on every model call; `progressive` when absent. An explicit tool
	 * activation still forces `full`. Hosts plug their "load tools on demand" setting in here.
	 */
	readonly readConfiguredMode?: () => ToolDisclosureMode;
	/** Shared and Session plugin MCP tools as currently registered, in catalog order. */
	readonly readMcpCatalog: () => readonly McpRuntimeToolDescriptor[];
	/** Tools the host injected for this Session only; they define its role and are always loaded. */
	readonly sessionToolNames?: readonly string[];
	readonly readPluginTools?: () => readonly { readonly name: string; readonly pluginId: string }[];
	readonly isExtensionTool?: (name: string) => boolean;
	/** A new child Session starts with its parent's loaded tools; a resumed one replays its own. */
	readonly initialActivations?: { readonly parentSessionId: string; readonly toolNames: readonly string[] };
	readonly createId?: () => string;
	readonly now?: () => number;
}

/**
 * Owns one Session's loaded-tool ledger and applies the disclosure policy to each model call. The
 * ledger is persisted as Conversation custom entries, so resume, branch switches and compaction see
 * the same loaded tools as the active branch recorded.
 *
 * A tool loaded inside the current context window does not join the request's tool list, which would
 * restart the provider's prompt cache. It runs by name and the model reads its definition from an
 * announcement the next tool result (or user input) carries. A compaction starts a new window and
 * lists everything loaded so far.
 */
export class CodingAgentToolDisclosureRuntime implements CodingAgentToolDisclosurePort, RuntimeDocumentParticipant {
	private ledger = new ToolActivationSequence();
	private readonly sessionToolNames: ReadonlySet<string>;
	private documentContext: RuntimeDocumentParticipantContext | undefined;
	private persistenceTail: Promise<void> = Promise.resolve();
	private pendingWrites = 0;
	/** Every tool name a model call has offered as eligible; gated tools stay known after they close. */
	private readonly seenToolNames = new Set<string>();
	/** The tools the latest model call could run; an announcement describes them. */
	private latestEligible: ReadonlyMap<string, RuntimeToolDefinition> = new Map();
	/** Late tools whose definition no tool result or user input has carried yet, in load order. */
	private pendingAnnouncements: string[] = [];
	/** False once a model call runs without a proxy (full mode): nothing is late then, so nothing is announced. */
	private announcing = true;
	private compactionId: string | undefined;

	constructor(private readonly options: CodingAgentToolDisclosureRuntimeOptions) {
		this.sessionToolNames = new Set(options.sessionToolNames ?? []);
	}

	resolveMode(activation: CodingAgentToolActivation): ToolDisclosureMode {
		return resolveToolDisclosureMode(activation, this.options.readConfiguredMode?.() ?? "progressive");
	}

	partition(input: {
		readonly activation: CodingAgentToolActivation;
		readonly eligible: ReadonlyMap<string, RuntimeToolDefinition>;
	}): ToolDisclosurePartition {
		for (const name of input.eligible.keys()) this.seenToolNames.add(name);
		this.latestEligible = input.eligible;
		const partition = partitionToolSurface({
			mode: this.resolveMode(input.activation),
			eligible: input.eligible,
			originOf: this.createOriginResolver(),
			ledger: this.ledger,
			createToolSearch: (index) =>
				createToolSearchTool({
					index,
					activate: (toolNames, query) => this.activate(toolNames, { kind: "search", query }),
					isLoaded: (name) => this.ledger.rank(name) !== undefined,
					isLate: (name) => this.ledger.isLate(name),
					announceAgain: (toolNames) => this.queueAnnouncements(toolNames),
					isKnownTool: (name) => this.readCatalog().some((entry) => entry.name === name),
				}),
			createStub: (tool) => createUnlistedToolStub(tool, (toolName) => this.activate([toolName], { kind: "call" })),
			createProxyFallback: createToolProxyFallback,
		});
		this.announcing = partition.proxy !== undefined;
		if (!this.announcing) this.pendingAnnouncements = [];
		return partition;
	}

	/**
	 * Wraps every tool a model call can run so that the result of a tool call also carries the
	 * definitions of the tools that call (or an earlier one) loaded. Whichever result finishes first
	 * delivers them, so the history always holds the definition before the model's next request.
	 */
	withLoadAnnouncements(
		tools: ReadonlyMap<string, RuntimeToolDefinition>,
		eligible: ReadonlyMap<string, RuntimeToolDefinition>,
	): ReadonlyMap<string, RuntimeToolDefinition> {
		return new Map(
			[...tools].map(([name, tool]) => [
				name,
				{
					...tool,
					execute: async (request) => {
						const result = await tool.execute(request);
						const announcement = this.drainAnnouncement(eligible);
						return announcement
							? { ...result, content: [...result.content, { type: "text" as const, text: announcement }] }
							: result;
					},
				},
			]),
		);
	}

	/**
	 * The definitions of the late tools no history text carries yet, for the user input that comes
	 * next, or undefined when there are none. Definitions come from the tools the latest model call
	 * could run; only a Session that has made no model call yet falls back to `fallback`.
	 */
	takeAnnouncement(fallback?: ReadonlyMap<string, ToolDefinitionSummary>): string | undefined {
		return this.drainAnnouncement(this.latestEligible.size > 0 ? this.latestEligible : (fallback ?? new Map()));
	}

	/** A tool the current call cannot run stays pending until a call can. */
	private drainAnnouncement(known: ReadonlyMap<string, ToolDefinitionSummary>): string | undefined {
		const ready = this.pendingAnnouncements.filter((name) => known.has(name));
		if (ready.length === 0) return undefined;
		this.pendingAnnouncements = this.pendingAnnouncements.filter((name) => !ready.includes(name));
		return renderLoadAnnouncement(ready.flatMap((name) => known.get(name) ?? []));
	}

	selectActiveToolNames(input: {
		readonly activation: CodingAgentToolActivation;
		readonly eligibleNames: readonly string[];
	}): readonly string[] {
		return selectActiveToolNames({
			mode: this.resolveMode(input.activation),
			eligibleNames: input.eligibleNames,
			originOf: this.createOriginResolver(),
			ledger: this.ledger,
		});
	}

	readMcpCatalog(): readonly McpRuntimeToolDescriptor[] {
		return this.options.readMcpCatalog();
	}

	activate(toolNames: readonly string[], source: ToolActivationSource): readonly string[] {
		const added = this.ledger.append(toolNames);
		if (added.length > 0) {
			this.persist({ version: 1, toolNames: added, source });
			this.queueAnnouncements(added);
		}
		return added;
	}

	/** Deferred tools this Session knows, in index order, whether or not a gate currently hides them. */
	readCatalog(): readonly { readonly name: string; readonly origin: ToolOrigin }[] {
		const originOf = this.createOriginResolver();
		const names = new Set([
			...this.seenToolNames,
			...this.options.readMcpCatalog().map(({ name }) => name),
			...(this.options.readPluginTools?.() ?? []).map(({ name }) => name),
		]);
		return [...names]
			.map((name) => ({ name, origin: originOf(name) }))
			.filter(({ name, origin }) => !isAlwaysLoaded(name, origin))
			.sort(compareIndexOrder);
	}

	activateForSkill(skill: SkillActivationInput["skill"], body: string): readonly string[] {
		const toolNames = resolveSkillActivation({ skill, body, catalog: this.readCatalog() });
		return toolNames.length > 0 ? this.activate(toolNames, { kind: "skill", skill: skill.name }) : [];
	}

	initialize(document: ConversationDocument, context: RuntimeDocumentParticipantContext): void {
		if (this.documentContext) throw new Error("Coding Agent tool disclosure is already initialized");
		this.documentContext = context;
		const replayed = replayToolActivations(document);
		this.ledger = replayed.ledger;
		this.compactionId = replayed.compactionId;
		const initial = this.options.initialActivations;
		if (replayed.ledger.sequence.length === 0 && initial && initial.toolNames.length > 0) {
			// The parent's tools are loaded before this Session's first request, so that request lists them.
			const added = this.ledger.append(initial.toolNames);
			this.ledger.startWindow();
			if (added.length > 0) {
				this.persist({
					version: 1,
					toolNames: added,
					source: { kind: "inherited", parentSessionId: initial.parentSessionId },
				});
			}
		}
	}

	/** A branch switch or fork replaces the active path and a compaction starts a new window; the ledger follows. */
	onDocumentChanged(document: ConversationDocument): void {
		const replayed = replayToolActivations(document);
		const compacted = replayed.compactionId !== this.compactionId;
		this.compactionId = replayed.compactionId;
		if (this.pendingWrites > 0) {
			// A load still being written is not in the document yet and must not be dropped.
			if (compacted) this.ledger.startWindow();
		} else {
			this.ledger = replayed.ledger;
		}
		// What the window now lists needs no announcement.
		this.pendingAnnouncements = this.pendingAnnouncements.filter((name) => this.ledger.isLate(name));
	}

	/** Resolves once every activation made so far is written. */
	async flush(): Promise<void> {
		await this.persistenceTail;
	}

	readLedger(): ToolActivationLedger {
		return this.ledger;
	}

	private queueAnnouncements(toolNames: readonly string[]): void {
		if (!this.announcing) return;
		for (const name of toolNames) {
			if (this.ledger.isLate(name) && !this.pendingAnnouncements.includes(name))
				this.pendingAnnouncements.push(name);
		}
	}

	private persist(data: ToolActivationEntryData): void {
		const context = this.documentContext;
		if (!context) return;
		const createId = this.options.createId ?? (() => crypto.randomUUID());
		const now = this.options.now ?? Date.now;
		this.pendingWrites += 1;
		this.persistenceTail = this.persistenceTail
			.then(() =>
				context.appendCustomEntry({
					entryId: createId(),
					customType: TOOL_ACTIVATION_ENTRY_TYPE,
					data,
					timestamp: new Date(now()).toISOString(),
				}),
			)
			.catch((error: unknown) => {
				console.warn("[coding-agent-runtime] failed to persist loaded tools", error);
			})
			.finally(() => {
				this.pendingWrites -= 1;
			});
	}

	private createOriginResolver(): (name: string) => ToolOrigin {
		return createToolOriginResolver({
			sessionToolNames: this.sessionToolNames,
			mcpCatalog: this.options.readMcpCatalog(),
			pluginTools: this.options.readPluginTools?.() ?? [],
			isExtensionTool: this.options.isExtensionTool ?? (() => false),
		});
	}
}
