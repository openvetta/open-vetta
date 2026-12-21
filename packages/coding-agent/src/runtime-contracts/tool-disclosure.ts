import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type { McpRuntimeToolDescriptor } from "@vetta/runtime-mcp";
import type { SkillProvenance } from "../resources/skills/contracts.js";
import type {
	ToolActivationLedger,
	ToolActivationSource,
	ToolDefinitionSummary,
	ToolDisclosureMode,
	ToolDisclosurePartition,
} from "../tool-policy/disclosure/contracts.js";
import type { CodingAgentToolActivation } from "./tool-runtime.js";

/**
 * One Session's progressive tool disclosure: which eligible tools are sent in full, which only run,
 * which are only indexed, and which deferred tools the Session has loaded. Loaded tools are read
 * live, so a load made by one model call is visible to the next call in the same Turn.
 */
export interface CodingAgentToolDisclosurePort {
	/** `full` for an explicit tool list, otherwise the configured mode. */
	resolveMode(activation: CodingAgentToolActivation): ToolDisclosureMode;
	partition(input: {
		readonly activation: CodingAgentToolActivation;
		readonly eligible: ReadonlyMap<string, RuntimeToolDefinition>;
	}): ToolDisclosurePartition;
	/**
	 * Wraps every tool a model call can run so the result of a tool call also carries the definitions
	 * of tools loaded since the last announcement. `eligible` supplies those definitions.
	 */
	withLoadAnnouncements(
		tools: ReadonlyMap<string, RuntimeToolDefinition>,
		eligible: ReadonlyMap<string, RuntimeToolDefinition>,
	): ReadonlyMap<string, RuntimeToolDefinition>;
	/**
	 * The definitions of tools loaded outside a tool call, for the user input that comes next; they
	 * are not part of what the user wrote. Undefined when nothing is waiting. Definitions come from the
	 * tools the latest model call could run; `fallback` serves a Session that has made no model call yet.
	 */
	takeAnnouncement(fallback?: ReadonlyMap<string, ToolDefinitionSummary>): string | undefined;
	/** The names the model can call for these eligible names, loaded tools included whether or not a request lists them; for state reporting. */
	selectActiveToolNames(input: {
		readonly activation: CodingAgentToolActivation;
		readonly eligibleNames: readonly string[];
	}): readonly string[];
	/** Shared and Session plugin MCP tools as currently registered, in catalog order. */
	readMcpCatalog(): readonly McpRuntimeToolDescriptor[];
	/** Loads the tools a skill needs (its plugin's tools and the tools its body names); returns the new ones. */
	activateForSkill(
		skill: { readonly name: string; readonly provenance?: SkillProvenance },
		body: string,
	): readonly string[];
	/** Returns the names that were not loaded before, in the order given. */
	activate(toolNames: readonly string[], source: ToolActivationSource): readonly string[];
	readLedger(): ToolActivationLedger;
}
