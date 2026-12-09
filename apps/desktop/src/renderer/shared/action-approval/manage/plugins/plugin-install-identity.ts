/** What the install stage headlines: a readable name for the package, plus where it comes from. */
export interface PluginInstallIdentity {
	name: string;
	/** Read off the file name, e.g. `git-0.8.0.vettapkg`; npm requests carry their own. */
	version?: string;
	/** Host for a URL. */
	detail?: string;
}

const PACKAGE_SUFFIX = /\.(vettapkg|zip|tgz|tar\.gz)$/i;
const TRAILING_VERSION = /^(.+?)[-_@]v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/;

function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

function fromFileName(file: string): { name: string; version?: string } {
	const stem = file.replace(PACKAGE_SUFFIX, "");
	const match = TRAILING_VERSION.exec(stem);
	return match ? { name: match[1]!, version: match[2]! } : { name: stem };
}

export function identifyPluginUrl(raw: string): PluginInstallIdentity {
	const value = raw.trim();
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return { name: value };
	}
	const file = url.pathname.split("/").filter(Boolean).pop();
	const parsed = file ? fromFileName(decodeSegment(file)) : { name: "" };
	return { ...parsed, name: parsed.name || url.hostname, detail: url.hostname || undefined };
}

export function identifyPluginPath(raw: string): PluginInstallIdentity {
	const value = raw.trim().replace(/[\\/]+$/, "");
	const base = value.slice(Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\")) + 1);
	const parsed = fromFileName(base);
	return { ...parsed, name: parsed.name || value };
}

/**
 * Splits an address before its last segment, so the stage can let the folder or host shrink
 * into an ellipsis while the file name stays readable.
 */
export function splitAddressTail(value: string): [head: string, tail: string] {
	const trimmed = value.replace(/[\\/]+$/, "");
	const separator = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
	if (separator < 0 || separator === trimmed.length - 1) return ["", value];
	return [value.slice(0, separator), value.slice(separator)];
}

/** Keeps both ends of a hex digest so it can still be compared against a published one by eye. */
export function shortDigest(digest: string): string {
	return digest.length > 20 ? `${digest.slice(0, 10)}…${digest.slice(-8)}` : digest;
}
