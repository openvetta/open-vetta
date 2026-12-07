import type { CodingAgentToolActivation } from "../../runtime-contracts/tool-runtime.js";
import type { ToolDisclosureMode } from "./contracts.js";

/** An explicit tool list is the caller's whole surface, so it is always sent in full. */
export function resolveToolDisclosureMode(
	activation: CodingAgentToolActivation,
	configured: ToolDisclosureMode,
): ToolDisclosureMode {
	return activation.mode === "explicit" ? "full" : configured;
}
