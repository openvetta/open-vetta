import { describe, expect, it } from "vitest";
import { chromeButtonGroupVariantFor } from "./platform";

describe("chromeButtonGroupVariantFor", () => {
	it("keeps glass only on macOS", () => {
		expect(chromeButtonGroupVariantFor("mac")).toBe("glass");
	});

	it("uses ghost on Windows and Linux", () => {
		expect(chromeButtonGroupVariantFor("windows")).toBe("ghost");
		expect(chromeButtonGroupVariantFor("linux")).toBe("ghost");
	});
});
