import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type { McpRuntimeToolDescriptor } from "@vetta/runtime-mcp";
import type { CodingAgentToolDisclosurePort } from "../../runtime-contracts/tool-disclosure.js";
import type { CodingAgentToolActivation } from "../../runtime-contracts/tool-runtime.js";
import type {
	ToolActivationLedger,
	ToolActivationSource,
	ToolDisclosureMode,
	ToolDisclosurePartition,
	ToolOrigin,
} from "../../tool-policy/disclosure/contracts.js";
import { resolveToolDisclosureMode } from "../../tool-policy/disclosure/mode.js";
import { partitionToolSurface, selectListedToolNames } from "../../tool-policy/disclosure/partition.js";
import { createToolOriginResolver } from "../../tool-policy/disclosure/tool-origins.js";
import { ToolActivationSequence } from "./activation-ledger.js";
import { createToolSearchTool } from "./tool-search-tool.js";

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
}

/** Owns one Session's loaded-tool ledger and applies the disclosure policy to each model call. */
export class CodingAgentToolDisclosureRuntime implements CodingAgentToolDisclosurePort {
	private readonly ledger = new ToolActivationSequence();
	private readonly sessionToolNames: ReadonlySet<string>;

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
		return partitionToolSurface({
			mode: this.resolveMode(input.activation),
			eligible: input.eligible,
			originOf: this.createOriginResolver(),
			ledger: this.ledger,
			createToolSearch: (index) =>
				createToolSearchTool({
					index,
					activate: (toolNames, query) => this.activate(toolNames, { kind: "search", query }),
				}),
		});
	}

	selectListedToolNames(input: {
		readonly activation: CodingAgentToolActivation;
		readonly eligibleNames: readonly string[];
	}): readonly string[] {
		return selectListedToolNames({
			mode: this.resolveMode(input.activation),
			eligibleNames: input.eligibleNames,
			originOf: this.createOriginResolver(),
			ledger: this.ledger,
		});
	}

	readMcpCatalog(): readonly McpRuntimeToolDescriptor[] {
		return this.options.readMcpCatalog();
	}

	activate(toolNames: readonly string[], _source: ToolActivationSource): readonly string[] {
		return this.ledger.append(toolNames);
	}

	readLedger(): ToolActivationLedger {
		return this.ledger;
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
