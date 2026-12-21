import { getVettaHomePath } from "@vetta/action-rpc";
import { getAppLanguage } from "../i18n/index.js";
import { getAppLogger } from "../logger.js";
import { mutateTasks } from "../scheduler/task-storage.js";
import { retireAgentProfiles } from "./agent-profile-retirement.js";
import { retireAgentTeams } from "./agent-team-retirement.js";
import { markRetiredTeamSkillsAsSwarm } from "./team-skill-swarm-marking.js";

const log = getAppLogger("agent-team-retirement");

let retired: Promise<void> | undefined;

/**
 * Runs the one-time retirement of agent profiles (ADR-0186) and Agent Teams (ADR-0184), then marks the Team
 * skills as swarm skills (ADR-0187), once per process; every caller gets the same promise.
 *
 * Conversation listing and opening wait on it, so a member record is never listed before it is archived and a
 * team conversation is never opened at the path it is about to leave.
 */
export function whenLegacyAgentDataRetired(): Promise<void> {
	retired ??= retire();
	return retired;
}

async function retire(): Promise<void> {
	const vettaHome = getVettaHomePath();
	try {
		// Released versions kept profiles inside `agent-teams/`, which the Team retirement archives, so the
		// profiles have to be converted first.
		await retireAgentProfiles({ vettaHome, mutateScheduledTasks: mutateTasks, log });
	} catch (error) {
		// Without the conversion the archive would take the user's profiles with it. Leave everything in place;
		// the next launch tries again.
		log.error("agent profile retirement failed; agent team retirement postponed", { error: errorMessage(error) });
		return;
	}
	try {
		await retireAgentTeams({ vettaHome, language: getAppLanguage(), log });
	} catch (error) {
		// Every step is derived from what is on disk, so a later launch resumes where this one stopped.
		log.error("agent team retirement failed", { error: errorMessage(error) });
		return;
	}
	try {
		const marked = await markRetiredTeamSkillsAsSwarm(vettaHome);
		if (marked.length > 0) log.info("retired team skills marked as swarm skills", { skills: marked });
	} catch (error) {
		// Nothing is recorded until every skill is done, so the next launch tries again.
		log.error("marking retired team skills as swarm skills failed", { error: errorMessage(error) });
	}
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
