import type { SwarmBrowserProfile } from "./swarm-browser-profiles.js";

/**
 * Workers drive the browser through the `agent-browser` CLI (the Browser Use skill), not through the
 * desktop's browser API. Its `--session` is per agent session already; `--restore <key>` (saved login
 * state) and `--profile <path>` (a whole Chrome profile) are shared by every session that names them,
 * so those are the persistent profiles a worker holds for its turn.
 */
export const AGENT_BROWSER_NAMESPACE = {
	restore: "agent-browser.restore",
	profile: "agent-browser.profile",
} as const;

const SHARED_STATE_FLAGS: Readonly<Record<string, string>> = {
	"--restore": AGENT_BROWSER_NAMESPACE.restore,
	"--profile": AGENT_BROWSER_NAMESPACE.profile,
};

/** Splits on whitespace and shell separators, dropping quotes; enough to read flags, not a shell parser. */
function words(command: string): string[] {
	const found: string[] = [];
	for (const match of command.matchAll(/"([^"]*)"|'([^']*)'|([;&|\n()]+)|([^\s"';&|()]+)/g)) {
		found.push(match[1] ?? match[2] ?? (match[3] ? ";" : (match[4] ?? "")));
	}
	return found;
}

function isAgentBrowser(word: string): boolean {
	return word === "agent-browser" || word.endsWith("/agent-browser");
}

/** The shared browser state each `agent-browser` call in `command` opens, in order, without repeats. */
export function persistentBrowserProfilesOf(command: string): SwarmBrowserProfile[] {
	if (!command.includes("agent-browser")) return [];
	const profiles = new Map<string, SwarmBrowserProfile>();
	let inCall = false;
	const all = words(command);
	for (let index = 0; index < all.length; index++) {
		const word = all[index] ?? "";
		if (word === ";") inCall = false;
		else if (isAgentBrowser(word)) inCall = true;
		if (!inCall) continue;
		const [flag, inline] = word.split(/=(.*)/s, 2);
		const namespace = flag ? SHARED_STATE_FLAGS[flag] : undefined;
		if (!namespace) continue;
		const profileId = inline ?? all[index + 1];
		if (!profileId || profileId === ";" || profileId.startsWith("-")) continue;
		profiles.set(JSON.stringify([namespace, profileId]), { namespace, profileId });
	}
	return [...profiles.values()];
}
