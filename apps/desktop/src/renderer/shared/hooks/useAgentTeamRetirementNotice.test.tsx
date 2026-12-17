// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureI18nReady, i18n } from "../i18n";
import { toastsAtom } from "../store/toast-atoms";
import { useAgentTeamRetirementNotice } from "./useAgentTeamRetirementNotice";

const takeNotice = vi.fn();
const showItemInFolder = vi.fn(async () => undefined);

beforeAll(async () => {
	await ensureI18nReady();
	await i18n.changeLanguage("en");
});

beforeEach(() => {
	takeNotice.mockReset();
	showItemInFolder.mockClear();
	getDefaultStore().set(toastsAtom, []);
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: { agentTeamRetirement: { takeNotice }, shell: { showItemInFolder } },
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
		expect(showItemInFolder).toHaveBeenCalledWith("/home/.vetta/archive/agent-team");
	});

	it("stays quiet when there is nothing to tell", async () => {
		takeNotice.mockResolvedValue(null);

		renderHook(() => useAgentTeamRetirementNotice());

		await waitFor(() => expect(takeNotice).toHaveBeenCalled());
		expect(getDefaultStore().get(toastsAtom)).toEqual([]);
	});
});
