import { describe, expect, it } from "vitest";
import { sidebarButtonGroupVariantFor } from "./platform";

describe("sidebarButtonGroupVariantFor", () => {
	it("keeps glass only on macOS", () => {
		expect(sidebarButtonGroupVariantFor("mac")).toBe("glass");
	});

	it("uses ghost on Windows and Linux", () => {
		expect(sidebarButtonGroupVariantFor("windows")).toBe("ghost");
		expect(sidebarButtonGroupVariantFor("linux")).toBe("ghost");
	});
});
