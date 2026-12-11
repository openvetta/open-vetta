// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { WindowControlButton } from "./WindowControlButton";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function rendered(kind: "minimize" | "maximize" | "restore" | "close"): { button: string; glyph: string } {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	act(() => root.render(<WindowControlButton control={{ kind, label: kind, action: () => {} }} />));
	const button = host.querySelector(`button[aria-label="${kind}"]`);
	const result = { button: button?.className ?? "", glyph: button?.querySelector("span")?.className ?? "" };
	act(() => root.unmount());
	host.remove();
	return result;
}

function glyphClass(kind: "minimize" | "maximize" | "restore" | "close"): string {
	return rendered(kind).glyph;
}

describe("WindowControlButton", () => {
	it.each([
		["minimize", "icon-[solar--minus-linear]"],
		["maximize", "icon-[solar--stop-linear]"],
		["restore", "icon-[solar--copy-linear]"],
		["close", "icon-[solar--close-linear]"],
	] as const)("draws the %s control with the Solar line icon", (kind, icon) => {
		expect(glyphClass(kind)).toContain(icon);
	});

	it.each(["maximize", "restore"] as const)("draws the %s glyph one step smaller without shrinking the button", (kind) => {
		const { button, glyph } = rendered(kind);
		expect(glyph).toContain("size-3");
		expect(glyph).not.toContain("size-3.5");
		expect(button).toContain("w-8");
		expect(button).toContain("h-7");
	});

	it("turns the close glyph white on its red hover background", () => {
		const { button } = rendered("close");
		expect(button).toContain("hover:bg-destructive");
		expect(button).toContain("hover:text-white");
		expect(button).not.toContain("hover:text-foreground");
	});
});
