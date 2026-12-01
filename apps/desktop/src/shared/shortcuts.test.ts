import { describe, expect, it } from "vitest";
import { getEffectiveShortcut, normalizeShortcutBindings } from "./shortcuts";

describe("workspace switching shortcuts", () => {
	it("drops stored overrides for workspace switching and always uses ctrl+number", () => {
		const bindings = normalizeShortcutBindings({ "switch-space-1": "mod+1", "new-session": "mod+shift+n" });
		expect(bindings).toEqual({ "new-session": "mod+shift+n" });
		expect(getEffectiveShortcut("switch-space-1", { "switch-space-1": "mod+1" } as never)).toBe("ctrl+1");
		expect(getEffectiveShortcut("switch-space-9", bindings)).toBe("ctrl+9");
	});
});
