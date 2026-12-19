import { describe, expect, it } from "vitest";
import { getFileIcon } from "./fileIcons";

describe("getFileIcon", () => {
	it.each([
		["package.json", "icon-[fluent-emoji-flat--package]"],
		["BUN.LOCK", "icon-[fluent-emoji-flat--locked]"],
		["vite.config.ts", "icon-[fluent-emoji-flat--high-voltage]"],
		["Button.test.tsx", "icon-[fluent-emoji-flat--test-tube]"],
		["global.d.ts", "icon-[fluent-emoji-flat--label]"],
		["Component.tsx", "icon-[fluent-emoji-flat--atom-symbol]"],
		["main.py", "icon-[fluent-emoji-flat--snake]"],
		["styles.css", "icon-[fluent-emoji-flat--artist-palette]"],
		["report.docx", "icon-[fluent-emoji-flat--page-facing-up]"],
		["budget.xlsx", "icon-[fluent-emoji-flat--bar-chart]"],
		["archive.tar.gz", "icon-[fluent-emoji-flat--card-file-box]"],
		[".env.local", "icon-[fluent-emoji-flat--key]"],
		["unknown.extension", "icon-[fluent-emoji-flat--page-facing-up]"],
	])("resolves %s by filename and suffix precedence", (name, expected) => {
		expect(getFileIcon(name, false)).toBe(expected);
	});

	it("uses closed and opened folder icons", () => {
		expect(getFileIcon("components", true, false)).toBe("icon-[fluent-emoji-flat--file-folder]");
		expect(getFileIcon("Components", true, true)).toBe("icon-[fluent-emoji-flat--open-file-folder]");
		expect(getFileIcon("misc", true, false)).toBe("icon-[fluent-emoji-flat--file-folder]");
		expect(getFileIcon("misc", true, true)).toBe("icon-[fluent-emoji-flat--open-file-folder]");
	});
});
