import { getVettaHomePath } from "@vetta/action-rpc";
import { agentProfileStore } from "../agent-profiles/agent-profile-store.js";
import { initPluginAgentPresetSync } from "../agent-profiles/plugin-agent-preset-sync.js";
import { getAppLanguage } from "../i18n/index.js";
import { getAppLogger } from "../logger.js";
import { retireAgentTeams } from "./agent-team-retirement.js";

const log = getAppLogger("agent-team-retirement");

let retired: Promise<void> | undefined;

/**
 * Runs the one-time Agent Team retirement (ADR-0184) once per process; every caller gets the same promise.
 *
 * Conversation listing and opening wait on it, so a member record is never listed before it is archived and a
 * team conversation is never opened at the path it is about to leave.
 */
export function whenAgentTeamsRetired(): Promise<void> {
	retired ??= retire();
	return retired;
}

async function retire(): Promise<void> {
	try {
		// The profile library is imported from `agent-teams/` on its first read. The retirement archives that
		// directory, so the import has to finish first, against a registry that already knows the plugin agents.
		initPluginAgentPresetSync();
		await agentProfileStore.list();
	} catch (error) {
		// Without the import the archive would take the user's profiles with it. Leave everything in place;
		// the next launch tries again.
		log.error("agent profile import failed; agent team retirement postponed", { error: errorMessage(error) });
		return;
	}
	try {
		await retireAgentTeams({ vettaHome: getVettaHomePath(), language: getAppLanguage(), log });
	} catch (error) {
		// Every step is derived from what is on disk, so a later launch resumes where this one stopped.
		log.error("agent team retirement failed", { error: errorMessage(error) });
	}
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
