import { describe, expect, it } from "vitest";
import {
	CODING_AGENT_TOOLS_CONFIGURATION,
	CODING_AGENT_TOOLS_CONFIGURATION_ID,
	toToolDisclosureMode,
} from "../src/public-api/settings.js";

describe("Coding Agent tool loading Runtime Configuration", () => {
	it("loads tools on demand by default and applies on the next turn", () => {
		expect(CODING_AGENT_TOOLS_CONFIGURATION_ID).toBe("coding.tools");
		expect(CODING_AGENT_TOOLS_CONFIGURATION.defaultValue).toEqual({ loadOnDemand: true });
		expect(CODING_AGENT_TOOLS_CONFIGURATION.apply).toBe("next-turn");
	});

	it("maps the switch to a disclosure mode", () => {
		expect(toToolDisclosureMode({ loadOnDemand: true })).toBe("progressive");
		expect(toToolDisclosureMode({ loadOnDemand: false })).toBe("full");
	});

	it("rejects a non-boolean switch", () => {
		expect(() => CODING_AGENT_TOOLS_CONFIGURATION.codec.decode({ loadOnDemand: "yes" })).toThrow("loadOnDemand");
		expect(CODING_AGENT_TOOLS_CONFIGURATION.codec.decode({ loadOnDemand: false })).toEqual({ loadOnDemand: false });
	});
});
