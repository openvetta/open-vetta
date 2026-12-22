import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicWriteJSONAsync } from "@vetta/toolkit/atomic-write";

const REPORT_FILE = "retirement.json";

/** What the Agent Team retirement did, kept in the archive so the notice is shown exactly once. */
export interface AgentTeamRetirementReport {
	readonly schemaVersion: 1;
	readonly completedAt: number;
	readonly convertedTeams: number;
	readonly convertedConversations: number;
	/** Names of the skills written for the user's Teams. */
	readonly skills: readonly string[];
	readonly archivePath: string;
	/** True until the user has been told. */
	readonly noticePending: boolean;
}

/** The figures the one-time notice shows. */
export interface AgentTeamRetirementNotice {
	readonly convertedTeams: number;
	readonly convertedConversations: number;
	readonly archivePath: string;
}

export async function readAgentTeamRetirementReport(
	archiveRoot: string,
): Promise<AgentTeamRetirementReport | undefined> {
	let value: unknown;
	try {
		value = JSON.parse(await readFile(join(archiveRoot, REPORT_FILE), "utf8"));
	} catch {
		return undefined;
	}
	if (typeof value !== "object" || value === null) return undefined;
	const report = value as Partial<AgentTeamRetirementReport>;
	if (
		report.schemaVersion !== 1 ||
		typeof report.convertedTeams !== "number" ||
		typeof report.convertedConversations !== "number" ||
		typeof report.archivePath !== "string"
	) {
		return undefined;
	}
	return {
		schemaVersion: 1,
		completedAt: typeof report.completedAt === "number" ? report.completedAt : 0,
		convertedTeams: report.convertedTeams,
		convertedConversations: report.convertedConversations,
		skills: Array.isArray(report.skills) ? report.skills.filter((name) => typeof name === "string") : [],
		archivePath: report.archivePath,
		noticePending: report.noticePending === true,
	};
}

export function writeAgentTeamRetirementReport(archiveRoot: string, report: AgentTeamRetirementReport): Promise<void> {
	return atomicWriteJSONAsync(join(archiveRoot, REPORT_FILE), report);
}

/**
 * Hands out the notice once: the first caller gets the figures and the report is marked as told, so a reload
 * or a second window does not show it again.
 */
export function takeAgentTeamRetirementNotice(archiveRoot: string): Promise<AgentTeamRetirementNotice | null> {
	const taken = noticeTail.then(() => takeNotice(archiveRoot));
	noticeTail = taken.catch(() => undefined);
	return taken;
}

let noticeTail: Promise<unknown> = Promise.resolve();

async function takeNotice(archiveRoot: string): Promise<AgentTeamRetirementNotice | null> {
	const report = await readAgentTeamRetirementReport(archiveRoot);
	if (!report?.noticePending) return null;
	await writeAgentTeamRetirementReport(archiveRoot, { ...report, noticePending: false });
	return {
		convertedTeams: report.convertedTeams,
		convertedConversations: report.convertedConversations,
		archivePath: report.archivePath,
	};
}
