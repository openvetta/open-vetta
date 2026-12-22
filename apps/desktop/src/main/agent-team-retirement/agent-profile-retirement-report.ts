import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicWriteJSONAsync } from "@vetta/toolkit/atomic-write";
import type { AgentProfileRetirementNotice } from "../../shared/agent-profile-retirement.js";

const REPORT_FILE = "retirement.json";

/** What the agent profile retirement did, kept in the archive so the notice is shown at most once. */
export interface AgentProfileRetirementReport {
	readonly schemaVersion: 1;
	readonly completedAt: number;
	readonly convertedProfiles: number;
	/** Names of the skills written for the user's profiles. */
	readonly skills: readonly string[];
	readonly rewrittenTasks: number;
	readonly archivePath: string;
	/** True until the user has been told; false from the start when nothing of theirs changed. */
	readonly noticePending: boolean;
}

export async function readAgentProfileRetirementReport(
	archiveRoot: string,
): Promise<AgentProfileRetirementReport | undefined> {
	let value: unknown;
	try {
		value = JSON.parse(await readFile(join(archiveRoot, REPORT_FILE), "utf8"));
	} catch {
		return undefined;
	}
	if (typeof value !== "object" || value === null) return undefined;
	const report = value as Partial<AgentProfileRetirementReport>;
	if (
		report.schemaVersion !== 1 ||
		typeof report.convertedProfiles !== "number" ||
		typeof report.rewrittenTasks !== "number" ||
		typeof report.archivePath !== "string"
	) {
		return undefined;
	}
	return {
		schemaVersion: 1,
		completedAt: typeof report.completedAt === "number" ? report.completedAt : 0,
		convertedProfiles: report.convertedProfiles,
		skills: Array.isArray(report.skills) ? report.skills.filter((name) => typeof name === "string") : [],
		rewrittenTasks: report.rewrittenTasks,
		archivePath: report.archivePath,
		noticePending: report.noticePending === true,
	};
}

export function writeAgentProfileRetirementReport(
	archiveRoot: string,
	report: AgentProfileRetirementReport,
): Promise<void> {
	return atomicWriteJSONAsync(join(archiveRoot, REPORT_FILE), report);
}

/** Hands out the notice once, like the Agent Team one: a reload or a second window stays quiet. */
export function takeAgentProfileRetirementNotice(archiveRoot: string): Promise<AgentProfileRetirementNotice | null> {
	const taken = noticeTail.then(() => takeNotice(archiveRoot));
	noticeTail = taken.catch(() => undefined);
	return taken;
}

let noticeTail: Promise<unknown> = Promise.resolve();

async function takeNotice(archiveRoot: string): Promise<AgentProfileRetirementNotice | null> {
	const report = await readAgentProfileRetirementReport(archiveRoot);
	if (!report?.noticePending) return null;
	await writeAgentProfileRetirementReport(archiveRoot, { ...report, noticePending: false });
	return {
		convertedProfiles: report.convertedProfiles,
		rewrittenTasks: report.rewrittenTasks,
		archivePath: report.archivePath,
	};
}
