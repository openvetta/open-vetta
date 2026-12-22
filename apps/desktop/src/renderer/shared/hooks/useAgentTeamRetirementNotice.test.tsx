// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureI18nReady, i18n } from "../i18n";
import { toastsAtom } from "../store/toast-atoms";
import { useAgentTeamRetirementNotice } from "./useAgentTeamRetirementNotice";

const takeNotice = vi.fn();
const takeProfileNotice = vi.fn();
const openedFolders: string[] = [];

beforeAll(async () => {
	await ensureI18nReady();
	await i18n.changeLanguage("en");
});

beforeEach(() => {
	takeNotice.mockReset().mockResolvedValue(null);
	takeProfileNotice.mockReset().mockResolvedValue(null);
	openedFolders.length = 0;
	getDefaultStore().set(toastsAtom, []);
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			agentTeamRetirement: { takeNotice, takeProfileNotice },
			shell: {
				showItemInFolder: async (path: string) => {
					openedFolders.push(path);
				},
			},
		},
	});
});

afterEach(() => {
	getDefaultStore().set(toastsAtom, []);
});

describe("useAgentTeamRetirementNotice", () => {
	it("tells the user what became of their Teams and opens the archive on request", async () => {
		takeNotice.mockResolvedValue({ convertedTeams: 2, convertedConversations: 5, archivePath: "/home/.vetta/archive/agent-team" });

		renderHook(() => useAgentTeamRetirementNotice());

		await waitFor(() => expect(getDefaultStore().get(toastsAtom)).toHaveLength(1));
		const [toast] = getDefaultStore().get(toastsAtom);
		expect(toast?.message).toBe(
			"2 teams became skills and 5 team conversations became ordinary conversations. The original team data and member records were moved to the archive.",
		);
		expect(toast?.durationMs).toBe(0);
		toast?.action?.onClick();
		expect(openedFolders).toEqual(["/home/.vetta/archive/agent-team"]);
	});

	it("tells the user their agents became skills and opens the profile archive on request", async () => {
		takeProfileNotice.mockResolvedValue({
			convertedProfiles: 3,
			rewrittenTasks: 1,
			archivePath: "/home/.vetta/archive/agent-profiles",
		});

		renderHook(() => useAgentTeamRetirementNotice());

		await waitFor(() => expect(getDefaultStore().get(toastsAtom)).toHaveLength(1));
		const [toast] = getDefaultStore().get(toastsAtom);
		expect(toast?.title).toBe("Agents are now skills");
		expect(toast?.message).toBe(
			"3 agents you created became skills, and 1 scheduled tasks now start with the matching skill. The original agent profiles were moved to the archive.",
		);
		expect(toast?.durationMs).toBe(0);
		toast?.action?.onClick();
		expect(openedFolders).toEqual(["/home/.vetta/archive/agent-profiles"]);
	});

	it("stays quiet when there is nothing to tell", async () => {
		let asked = 0;
		const nothing = async () => {
			asked += 1;
			return null;
		};
		takeNotice.mockImplementation(nothing);
		takeProfileNotice.mockImplementation(nothing);

		renderHook(() => useAgentTeamRetirementNotice());

		await waitFor(() => expect(asked).toBe(2));
		expect(getDefaultStore().get(toastsAtom)).toEqual([]);
	});
});
