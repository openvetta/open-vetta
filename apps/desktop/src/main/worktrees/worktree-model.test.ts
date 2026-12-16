import { describe, expect, it } from "vitest";
import { uniqueBranchName } from "./worktree-model.js";

describe("branch names", () => {
	it("numbers a generated name that is taken", () => {
		expect(uniqueBranchName("fix", new Set())).toBe("vetta/fix");
		expect(uniqueBranchName("fix", new Set(["vetta/fix", "vetta/fix-2"]))).toBe("vetta/fix-3");
	});
});
