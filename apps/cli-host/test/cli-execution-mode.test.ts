import { describe, expect, it } from "vitest";
import { resolveCliExecutionMode } from "../src/rpc/runtime-host/cli-session-assembly.js";

describe("resolveCliExecutionMode", () => {
	it("defaults to sandbox when no explicit flag is provided", () => {
		expect(resolveCliExecutionMode({})).toBe("sandbox");
	});

	it("honors explicit executionMode flag", () => {
		expect(resolveCliExecutionMode({ executionMode: "full-access" })).toBe("full-access");
		expect(resolveCliExecutionMode({ executionMode: "sandbox" })).toBe("sandbox");
	});
});
