import { describe, expect, it } from "vitest";
import { isLongPastedText, LONG_PASTE_CHAR_LIMIT, LONG_PASTE_LINE_LIMIT } from "./persist-pasted-text";

describe("isLongPastedText", () => {
	it("keeps ordinary snippets inline", () => {
		expect(isLongPastedText("")).toBe(false);
		expect(isLongPastedText("a".repeat(LONG_PASTE_CHAR_LIMIT))).toBe(false);
		expect(isLongPastedText(Array.from({ length: LONG_PASTE_LINE_LIMIT }, () => "x").join("\n"))).toBe(false);
	});

	it("flags a single-line minified payload by length", () => {
		expect(isLongPastedText("a".repeat(LONG_PASTE_CHAR_LIMIT + 1))).toBe(true);
	});

	it("flags a formatted file by line count even when it is short in characters", () => {
		expect(isLongPastedText(Array.from({ length: LONG_PASTE_LINE_LIMIT + 1 }, () => "x").join("\n"))).toBe(true);
	});
});
