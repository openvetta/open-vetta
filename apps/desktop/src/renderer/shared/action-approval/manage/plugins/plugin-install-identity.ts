/** What the install stage headlines: a readable name for the package, plus where it comes from. */
export interface PluginInstallIdentity {
	name: string;
	/** Host for a URL, containing folder for a local package. */
	detail?: string;
}

const PACKAGE_SUFFIX = /\.(vettapkg|zip|tgz|tar\.gz)$/i;

function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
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
	const name = file ? decodeSegment(file).replace(PACKAGE_SUFFIX, "") : "";
	return { name: name || url.hostname, detail: url.hostname || undefined };
}

export function identifyPluginPath(raw: string): PluginInstallIdentity {
	const value = raw.trim().replace(/[\\/]+$/, "");
	const separator = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
	const base = separator >= 0 ? value.slice(separator + 1) : value;
	return {
		name: base.replace(PACKAGE_SUFFIX, "") || value,
		detail: separator > 0 ? value.slice(0, separator) : undefined,
	};
}

/** Keeps both ends of a hex digest so it can still be compared against a published one by eye. */
export function shortDigest(digest: string): string {
	return digest.length > 20 ? `${digest.slice(0, 10)}…${digest.slice(-8)}` : digest;
}
