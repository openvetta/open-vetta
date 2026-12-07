import { describe, expect, test } from "vitest";
import {
	DEFAULT_COMPACTION_SETTINGS,
	fingerprintCompactionPrefix,
	getCompactHardLimit,
	getCompactionPressure,
	getCompactThreshold,
	PREFIRE_LEAD_PERCENT,
} from "../src/compaction/index.js";
import type { CodingAgentSessionEntry as SessionEntry } from "../src/sessions/index.js";

function entry(id: string, type = "message"): SessionEntry {
	return { id, type } as unknown as SessionEntry;
}

function compactionEntry(id: string): SessionEntry {
	return { id, type: "compaction" } as unknown as SessionEntry;
}

describe("fingerprintCompactionPrefix", () => {
	test("stable for identical prefix, changes when prefix changes", () => {
		const entries = [entry("a"), entry("b"), entry("c"), entry("d")];
		const fp1 = fingerprintCompactionPrefix(entries, "c");
		const fp2 = fingerprintCompactionPrefix([entry("a"), entry("b"), entry("c"), entry("e")], "c");
		expect(fp1).toBeDefined();
		// 前缀（a,b）与 firstKept（c）相同 → 指纹一致，尾部差异不影响
		expect(fp2).toBe(fp1);
		const fp3 = fingerprintCompactionPrefix([entry("a"), entry("X"), entry("c"), entry("d")], "c");
		expect(fp3).not.toBe(fp1);
	});

	test("undefined when firstKeptEntryId is not on the branch", () => {
		expect(fingerprintCompactionPrefix([entry("a"), entry("b")], "zzz")).toBeUndefined();
	});

	test("prefix starts after the last compaction entry", () => {
		const before = [entry("a"), entry("b"), entry("c"), entry("d")];
		const after = [entry("a"), compactionEntry("comp"), entry("b"), entry("c"), entry("d")];
		// boundary 变化 → 覆盖的前缀不同 → 指纹不同
		expect(fingerprintCompactionPrefix(after, "d")).not.toBe(fingerprintCompactionPrefix(before, "d"));
	});

	test("undefined when firstKept falls before the last compaction boundary", () => {
		const entries = [entry("a"), entry("b"), compactionEntry("comp"), entry("c")];
		expect(fingerprintCompactionPrefix(entries, "a")).toBeUndefined();
	});
});

describe("getCompactionPressure", () => {
	const window = 200_000;
	const settings = DEFAULT_COMPACTION_SETTINGS;
	const threshold = getCompactThreshold(window, settings);
	const hardLimit = getCompactHardLimit(window, settings);
	const lead = Math.floor((window * PREFIRE_LEAD_PERCENT) / 100);

	test("rises from prefire through the threshold to the hard limit", () => {
		expect(getCompactionPressure(threshold - lead - 1, window, settings)).toBe("below");
		expect(getCompactionPressure(threshold - lead, window, settings)).toBe("prefire");
		expect(getCompactionPressure(threshold, window, settings)).toBe("prefire");
		expect(getCompactionPressure(threshold + 1, window, settings)).toBe("threshold");
		expect(getCompactionPressure(hardLimit, window, settings)).toBe("threshold");
		expect(getCompactionPressure(hardLimit + 1, window, settings)).toBe("hard-limit");
	});

	test("puts the hard limit halfway between the threshold and the window", () => {
		expect(hardLimit).toBe(threshold + (window - threshold) / 2);
	});

	test("never asks for compaction without a context window", () => {
		expect(getCompactionPressure(1000, 0, settings)).toBe("below");
	});
});
