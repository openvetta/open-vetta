import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicWriteFileAsync } from "@vetta/toolkit/atomic-write";
import { isMissing, pathExists } from "./legacy-agent-team-sources.js";

const MAX_SKILL_NAME_LENGTH = 64;

/**
 * Skill directory name for something converted from a retired feature: lowercase ASCII words of its display name
 * after `prefix`, or a digest of its id when the name has no ASCII words (Chinese names, emoji). The display name
 * survives as the skill's `alias`.
 */
export function convertedSkillBaseName(prefix: string, name: string, id: string): string {
	const words = (
		name
			.normalize("NFKD")
			.toLowerCase()
			.match(/[a-z0-9]+/g) ?? []
	).filter((word) => word !== prefix);
	const slug = words
		.join("-")
		.slice(0, MAX_SKILL_NAME_LENGTH - `${prefix}--99`.length)
		.replace(/-+$/u, "");
	if (slug) return `${prefix}-${slug}`;
	return `${prefix}-${createHash("sha256").update(id, "utf8").digest("hex").slice(0, 8)}`;
}

/** The n-th candidate name; the first is the base name, later ones avoid a skill the user already has. */
export function convertedSkillCandidateName(baseName: string, attempt: number): string {
	return attempt === 0 ? baseName : `${baseName}-${attempt + 1}`;
}

export interface ConvertedSkill {
	readonly skillsRoot: string;
	readonly baseName: string;
	/** Frontmatter key whose value is the source id, so a rerun recognizes the skill it wrote before. */
	readonly marker: string;
	readonly sourceId: string;
	readonly render: (name: string) => string;
}

/**
 * Writes the skill under the first free name and returns that name. A skill already carrying this source's
 * marker is the output of an earlier run and is kept as it is; a directory the user owns is never touched.
 */
export async function writeConvertedSkill(skill: ConvertedSkill): Promise<string> {
	const markerLine = `${skill.marker}: ${JSON.stringify(skill.sourceId)}`;
	for (let attempt = 0; ; attempt += 1) {
		const name = convertedSkillCandidateName(skill.baseName, attempt);
		const file = join(skill.skillsRoot, name, "SKILL.md");
		const existing = await readOptionalText(file);
		if (existing !== undefined) {
			if (existing.includes(markerLine)) return name;
			continue;
		}
		if (await pathExists(join(skill.skillsRoot, name))) continue;
		await atomicWriteFileAsync(file, skill.render(name));
		return name;
	}
}

export function indent(text: string): string {
	return text
		.trim()
		.split("\n")
		.map((line) => (line.length > 0 ? `  ${line}` : ""))
		.join("\n");
}

export function singleLine(text: string): string {
	return text.replace(/\s+/gu, " ").trim();
}

export function truncate(text: string, maximum: number): string {
	const flat = singleLine(text);
	return flat.length <= maximum ? flat : `${flat.slice(0, maximum - 1)}…`;
}

export function yamlString(value: string): string {
	return JSON.stringify(singleLine(value));
}

async function readOptionalText(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
}
