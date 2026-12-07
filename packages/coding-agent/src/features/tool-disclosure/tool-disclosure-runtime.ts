import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type { McpRuntimeToolDescriptor } from "@vetta/runtime-mcp";
import type { CodingAgentToolDisclosurePort } from "../../runtime-contracts/tool-disclosure.js";
import type { CodingAgentToolActivation } from "../../runtime-contracts/tool-runtime.js";
import type {
	ToolActivationLedger,
	ToolActivationSource,
	ToolDisclosurePartition,
	ToolOrigin,
} from "../../tool-policy/disclosure/contracts.js";
import { resolveToolDisclosureMode } from "../../tool-policy/disclosure/mode.js";
import { partitionToolSurface, selectListedToolNames } from "../../tool-policy/disclosure/partition.js";
import { resolveToolOrigin } from "../../tool-policy/disclosure/tool-origins.js";
import { ToolActivationSequence } from "./activation-ledger.js";
import { createToolSearchTool } from "./tool-search-tool.js";

export interface CodingAgentToolDisclosureRuntimeOptions {
	/** Shared and Session plugin MCP tools as currently registered, in catalog order. */
	readonly readMcpCatalog: () => readonly McpRuntimeToolDescriptor[];
}

/** Owns one Session's loaded-tool ledger and applies the disclosure policy to each model call. */
export class CodingAgentToolDisclosureRuntime implements CodingAgentToolDisclosurePort {
	private readonly ledger = new ToolActivationSequence();
	private readonly originOfTool = (toolName: string): ToolOrigin =>
		resolveToolOrigin(this.options.readMcpCatalog(), toolName);

	constructor(private readonly options: CodingAgentToolDisclosureRuntimeOptions) {}

	partition(input: {
		readonly activation: CodingAgentToolActivation;
		readonly eligible: ReadonlyMap<string, RuntimeToolDefinition>;
	}): ToolDisclosurePartition {
		return partitionToolSurface({
			mode: resolveToolDisclosureMode(input.activation),
			eligible: input.eligible,
			originOf: this.originOfTool,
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
			mode: resolveToolDisclosureMode(input.activation),
			eligibleNames: input.eligibleNames,
			originOf: this.originOfTool,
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
}
