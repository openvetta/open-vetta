import { SWARM_TOOL_PHASES } from "@vetta/coding-agent/session-extensions";
import { describe, expect, it } from "vitest";
import enChat from "../../../shared/i18n/locales/en/chat.json";
import zhChat from "../../../shared/i18n/locales/zh/chat.json";
import { toolPhaseText } from "./tool-phase";

const translate =
	(chat: typeof zhChat) =>
	(key: string): string =>
		key.split(".").reduce<unknown>((at, part) => (at as Record<string, unknown>)[part], chat) as string;

describe("a tool call's phase", () => {
	it("words every swarm phase in the user's language", () => {
		for (const phase of Object.values(SWARM_TOOL_PHASES)) {
			for (const chat of [zhChat, enChat]) {
				const text = toolPhaseText(phase, translate(chat as typeof zhChat) as never);
				expect(text).toBeTruthy();
				expect(text).not.toContain("swarm.");
			}
		}
	});

	it("shows any other phase as the tool reported it", () => {
		expect(toolPhaseText("Running tests", ((key: string) => key) as never)).toBe("Running tests");
	});
});
