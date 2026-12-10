import { describe, expect, it } from "vitest";
import {
	CODING_AGENT_EXPERIMENTAL_CONFIGURATION,
	CODING_AGENT_EXPERIMENTAL_CONFIGURATION_ID,
} from "../src/public-api/settings.js";

describe("Coding Agent experimental features Runtime Configuration", () => {
	it("keeps codemode off by default and applies on the next turn", () => {
		expect(CODING_AGENT_EXPERIMENTAL_CONFIGURATION_ID).toBe("coding.experimental");
		expect(CODING_AGENT_EXPERIMENTAL_CONFIGURATION.defaultValue).toEqual({ codemode: false });
		expect(CODING_AGENT_EXPERIMENTAL_CONFIGURATION.apply).toBe("next-turn");
	});

	it("rejects a non-boolean switch", () => {
		expect(() => CODING_AGENT_EXPERIMENTAL_CONFIGURATION.codec.decode({ codemode: "yes" })).toThrow("codemode");
		expect(CODING_AGENT_EXPERIMENTAL_CONFIGURATION.codec.decode({ codemode: true })).toEqual({ codemode: true });
	});
});
