import { describe, expect, it } from "vitest";
import { FIND_TOOL_DESCRIPTION, GLOB_TOOL_DESCRIPTION, READ_TOOL_DESCRIPTION } from "../../src/coding/index.js";

describe("coding tool description routing", () => {
	it("makes glob the primary path matcher and find a non-duplicative fallback", () => {
		expect(GLOB_TOOL_DESCRIPTION).toContain("Primary tool");
		// glob never names `find`: the fallback is unregistered by default, and a description
		// that routes to an invisible tool is what `tool-description-references` guards against.
		expect(GLOB_TOOL_DESCRIPTION).not.toContain("`find`");
		expect(FIND_TOOL_DESCRIPTION).toContain("Deferred high-volume");
		expect(FIND_TOOL_DESCRIPTION).toContain("For ordinary file matching, use `glob` instead");
	});

	it("splits file and directory matching between glob and find", () => {
		expect(GLOB_TOOL_DESCRIPTION).toContain("Results are FILES only, never directories");
		expect(GLOB_TOOL_DESCRIPTION).toContain("most recently modified first");
		expect(FIND_TOOL_DESCRIPTION).toContain("directory paths, which `glob` never returns");
	});

	it("keeps the platform read description product-neutral", () => {
		expect(READ_TOOL_DESCRIPTION).toContain("prefixed with their line number");
		expect(READ_TOOL_DESCRIPTION).toContain("offset and limit");
		expect(READ_TOOL_DESCRIPTION).toContain("vision-capable model can inspect");
		expect(READ_TOOL_DESCRIPTION).toContain("prefer this tool when visual understanding");
		expect(READ_TOOL_DESCRIPTION).toContain("`pages`");
		expect(READ_TOOL_DESCRIPTION).not.toContain("SKILL.md");
		expect(READ_TOOL_DESCRIPTION).not.toContain("invoke_skill");
	});
});
