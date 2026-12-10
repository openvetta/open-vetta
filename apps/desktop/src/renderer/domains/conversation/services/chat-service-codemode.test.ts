import { describe, expect, it } from "vitest";
import { extractToolUiDetails } from "./chat-service";

const call = { toolName: "read", inputPreview: '{"path":"a.ts"}', status: "ok", durationMs: 12, summary: "file text" };

describe("codemode details", () => {
	it("carries calls, duration and error into the card details", () => {
		expect(
			extractToolUiDetails(undefined, {
				kind: "codemode",
				calls: [call, { ...call, status: "error", summary: "ENOENT" }],
				durationMs: 90,
				error: { kind: "timeout", message: "took too long" },
			}),
		).toEqual({
			codemode: {
				kind: "codemode",
				calls: [call, { ...call, status: "error", summary: "ENOENT" }],
				durationMs: 90,
				error: { kind: "timeout", message: "took too long" },
			},
		});
	});

	it("reads details nested under the result", () => {
		const parsed = extractToolUiDetails({ details: { kind: "codemode", calls: [], durationMs: 5 } }, undefined);
		expect(parsed?.codemode).toEqual({ kind: "codemode", calls: [], durationMs: 5 });
	});

	it("drops malformed calls and error shapes instead of throwing", () => {
		const parsed = extractToolUiDetails(undefined, {
			kind: "codemode",
			calls: [null, 7, { inputPreview: "no name" }, { toolName: "bash" }],
			error: { kind: "mystery", message: "x" },
		});
		expect(parsed?.codemode).toEqual({
			kind: "codemode",
			calls: [{ toolName: "bash", inputPreview: "", status: "ok", durationMs: 0, summary: "" }],
			durationMs: 0,
		});
	});

	it("yields nothing for another kind, a missing calls list, or no details", () => {
		expect(extractToolUiDetails(undefined, { kind: "codemode", calls: "nope" })).toBeUndefined();
		expect(extractToolUiDetails(undefined, { kind: "other", calls: [] })).toBeUndefined();
		expect(extractToolUiDetails(undefined, undefined)).toBeUndefined();
	});
});
