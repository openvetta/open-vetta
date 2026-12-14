import { describe, expect, it } from "vitest";
import { createLangfuseRuntimeTracerFromEnv } from "./langfuse.js";

describe("createLangfuseRuntimeTracerFromEnv", () => {
	it("returns undefined immediately when VETTA_TRACING is not langfuse", () => {
		expect(createLangfuseRuntimeTracerFromEnv({})).toBeUndefined();
		expect(createLangfuseRuntimeTracerFromEnv({ VETTA_TRACING: "off" })).toBeUndefined();
	});
});
