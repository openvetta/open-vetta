// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseDefaultConversationFilter } from "./project-atoms";

describe("default conversation filter", () => {
	it("falls back to conversations when the former Claw tier was stored", () => {
		expect(parseDefaultConversationFilter({ schemaVersion: 1, filter: "claw" })).toBe("conversation");
	});

	it("falls back to the conversation filter for unusable stored values", () => {
		expect(parseDefaultConversationFilter(null)).toBe("conversation");
		expect(parseDefaultConversationFilter([])).toBe("conversation");
		expect(parseDefaultConversationFilter({ schemaVersion: 99, filter: "tag:t1" })).toBe("conversation");
		expect(parseDefaultConversationFilter({ schemaVersion: 1, filter: "nope" })).toBe("conversation");
	});
});
