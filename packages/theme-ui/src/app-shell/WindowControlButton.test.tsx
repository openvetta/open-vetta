// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { WindowControlButton } from "./WindowControlButton";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function glyphClass(kind: "minimize" | "maximize" | "restore" | "close"): string {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	act(() => root.render(<WindowControlButton control={{ kind, label: kind, action: () => {} }} />));
	const className = host.querySelector(`button[aria-label="${kind}"] > span`)?.className ?? "";
	act(() => root.unmount());
	host.remove();
	return className;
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
});
