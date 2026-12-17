import { describe, expect, it } from "vitest";
import { findDangerousFlag } from "../../../src/composition/swarm/dangerous-command-flags.js";

const FLAGS = ["--skip-checks", "-Z"];

describe("findDangerousFlag", () => {
	it.each([
		["tool run --skip-checks", "--skip-checks"],
		["tool run --skip-checks=true", "--skip-checks"],
		["tool run '--skip-checks'", "--skip-checks"],
		['cd sub && tool "--skip-checks" -p hi', "--skip-checks"],
		["tool -Z", "-Z"],
		["(tool --skip-checks)", "--skip-checks"],
	])("finds the flag in %s", (command, flag) => {
		expect(findDangerousFlag(command, FLAGS)).toBe(flag);
	});

	it.each([
		"tool --skip-checks-later",
		"tool --no-skip-checks",
		"echo /tmp/--skip-checks",
		"tool -Zq",
		"echo skip-checks",
	])("ignores %s, where the flag is only part of an argument", (command) => {
		expect(findDangerousFlag(command, FLAGS)).toBeUndefined();
	});

	it("checks nothing when the user's list is empty", () => {
		expect(findDangerousFlag("tool --skip-checks", [])).toBeUndefined();
		expect(findDangerousFlag("tool --skip-checks", ["  "])).toBeUndefined();
	});
});
