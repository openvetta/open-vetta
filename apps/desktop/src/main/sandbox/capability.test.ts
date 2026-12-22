import { describe, expect, it } from "vitest";
import { SandboxUnavailableError, toSandboxUnavailableError } from "./capability.js";

describe("sandbox capability errors", () => {
	it("builds a structured SandboxUnavailableError with code and capability details", () => {
		const error = toSandboxUnavailableError({
			status: "unavailable",
			backend: null,
			platform: "linux",
			reason: "binary_not_found",
			details: "bwrap missing",
		});

		expect(error).toBeInstanceOf(SandboxUnavailableError);
		expect(error.code).toBe("SANDBOX_UNAVAILABLE");
		expect(error.capability.platform).toBe("linux");
		expect(error.capability.reason).toBe("binary_not_found");
		expect(error.message).toContain("binary_not_found");
	});
});
