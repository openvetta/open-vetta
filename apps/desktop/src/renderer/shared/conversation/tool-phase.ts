import { SWARM_TOOL_PHASES } from "@vetta/coding-agent/session-extensions";
import type { TFunction } from "i18next";

/** A tool call's phase as the user reads it. Swarm phases are keys to translate; any other is shown as reported. */
export function toolPhaseText(phase: string, t: TFunction<"chat">): string {
	switch (phase) {
		case SWARM_TOOL_PHASES.preparingCopies:
			return t("toolCall.phase.preparingCopies");
		case SWARM_TOOL_PHASES.commandQueued:
			return t("toolCall.phase.commandQueued");
		case SWARM_TOOL_PHASES.commandRunning:
			return t("toolCall.phase.commandRunning");
		default:
			return phase;
	}
}
