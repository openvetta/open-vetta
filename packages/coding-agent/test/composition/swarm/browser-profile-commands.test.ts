import { describe, expect, it } from "vitest";
import {
	AGENT_BROWSER_NAMESPACE,
	persistentBrowserProfilesOf,
} from "../../../src/composition/swarm/browser-profile-commands.js";

const restore = (profileId: string) => ({ namespace: AGENT_BROWSER_NAMESPACE.restore, profileId });
const profile = (profileId: string) => ({ namespace: AGENT_BROWSER_NAMESPACE.profile, profileId });

describe("persistent browser profiles in a command", () => {
	it("reads the saved login and Chrome profile an agent-browser call opens", () => {
		expect(persistentBrowserProfilesOf('agent-browser --session "$S" --restore shop open https://x.test')).toEqual([
			restore("shop"),
		]);
		expect(persistentBrowserProfilesOf("agent-browser --profile=/home/me/chrome --headed open x")).toEqual([
			profile("/home/me/chrome"),
		]);
		expect(
			persistentBrowserProfilesOf(
				"cd /w && agent-browser --restore 'shop' open a; /opt/bin/agent-browser --restore mail open b; agent-browser --restore shop snapshot",
			),
		).toEqual([restore("shop"), restore("mail")]);
	});

	it("ignores the per-session state and flags that belong to other commands", () => {
		expect(persistentBrowserProfilesOf('agent-browser --session "$VETTA_AGENT_SESSION_ID" open x')).toEqual([]);
		expect(persistentBrowserProfilesOf("agent-browser --version && git restore --profile x")).toEqual([]);
		expect(persistentBrowserProfilesOf("chrome --profile work")).toEqual([]);
		expect(persistentBrowserProfilesOf("agent-browser --restore --headed open x")).toEqual([]);
	});
});
