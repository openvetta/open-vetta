// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { applyMode } from "./theme";

describe("applyMode", () => {
	it("marks the root with the mode and writes that mode's theme tokens", () => {
		const root = document.createElement("html");

		applyMode("dark", root);
		const darkBackground = root.style.getPropertyValue("--background");
		expect(root.getAttribute("data-mode")).toBe("dark");

		applyMode("light", root);
		expect(root.getAttribute("data-mode")).toBe("light");
		expect(root.style.getPropertyValue("--background")).not.toBe(darkBackground);
		expect(root.style.getPropertyValue("--foreground")).not.toBe("");
	});

	it("uses the system font stack instead of the desktop's macOS-first one", () => {
		const root = document.createElement("html");

		applyMode("light", root);

		expect(root.style.getPropertyValue("--font-sans")).toMatch(/^system-ui/u);
	});
});
