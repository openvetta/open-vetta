import { expect, it } from "vitest";
import { countCodePoints } from "../../src/context-composition/code-points.js";

it.each(["", "abc", "中文", "a😀b👨‍👩‍👧", "\ud83d", "\ude00\ud83d", "\ud83d\ud83d\ude00"])(
	"counts %j like Array.from",
	(text) => {
		expect(countCodePoints(text)).toBe(Array.from(text).length);
	},
);
