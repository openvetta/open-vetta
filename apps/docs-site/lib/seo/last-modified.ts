import { execFileSync } from "node:child_process";
import contentDates from "./content-dates.generated.json";


let shallowRepository: boolean | undefined;

function isShallowRepository(): boolean {
	if (shallowRepository !== undefined) return shallowRepository;
	try {
		shallowRepository =
			execFileSync("git", ["rev-parse", "--is-shallow-repository"], { encoding: "utf8", windowsHide: true }).trim() !== "false";
	} catch {
		shallowRepository = true;
	}
	return shallowRepository;
}

function readGitLastModified(filePath: string): string | undefined {
	// A shallow clone reports the checkout commit for every file, which is a wrong date rather than a missing one.
	if (isShallowRepository()) return undefined;
	try {
		const iso = execFileSync("git", ["log", "-1", "--format=%cI", "--", filePath], {
			encoding: "utf8",
			windowsHide: true,
		}).trim();
		return iso || undefined;
	} catch {
		return undefined;
	}
}

function readManifestLastModified(filePath: string): string | undefined {
	const normalized = filePath.replaceAll("\\", "/").replace(/^\.\//u, "");
	const match = /(?:^|\/)content\/docs\/(.+)$/u.exec(normalized);
	const key = match ? match[1] : normalized;
	return (contentDates as Record<string, string>)[key];
}

/**
 * Hosted builds upload the source without `.git`, so Git history is only available locally and in CI.
 * `content-dates.generated.json` (see scripts/generate-content-dates.mjs) carries the same dates to those builds.
 */
export function getContentLastModified(filePath: string): string | undefined {
	if (!filePath) return undefined;
	return readGitLastModified(filePath) ?? readManifestLastModified(filePath);
}
