/** Platform detection utilities */

export const isMac = navigator.platform.toUpperCase().includes("MAC");
export const isWindows = navigator.platform.toUpperCase().includes("WIN");

/** 把平台写到 `<html data-platform>`，供仅在某个平台生效的样式（如 macOS 原生毛玻璃）选择。 */
export function applyPlatformAttribute(): void {
	document.documentElement.dataset.platform = isMac ? "mac" : isWindows ? "windows" : "linux";
	if (isMac) void markSmallWindowCorners();
}

interface UserAgentData {
	getHighEntropyValues(hints: readonly string[]): Promise<{ platformVersion?: string }>;
}

/** macOS 26 起窗口圆角变大；更早的系统在 `<html>` 上打标记，让与窗口圆角对齐的样式用小一档。 */
async function markSmallWindowCorners(): Promise<void> {
	const data = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
	const version = await data?.getHighEntropyValues(["platformVersion"]).catch(() => null);
	const major = Number.parseInt(version?.platformVersion ?? "", 10);
	// 按旧 SDK 构建的应用在 macOS 26 上读到的是兼容版本号 16。
	if (major < 16) document.documentElement.dataset.windowCorners = "small";
}

/** Display-friendly modifier key name */
export const modKey = isMac ? "⌘" : "Ctrl";
export const altKey = isMac ? "⌥" : "Alt";
export const shiftKey = "⇧";
export const ctrlKey = isMac ? "⌃" : "Ctrl";

/**
 * Convert a KeyboardEvent into a serialized shortcut string.
 * Format: "mod+shift+alt+key" (lowercase, sorted modifiers)
 *
 * "mod" = Meta on Mac, Control on Windows/Linux.
 */
export function eventToShortcut(e: KeyboardEvent): string | null {
	const key = e.key;
	// Ignore bare modifier presses
	if (["Control", "Meta", "Alt", "Shift"].includes(key)) return null;

	const parts: string[] = [];
	const mod = isMac ? e.metaKey : e.ctrlKey;
	if (mod) parts.push("mod");
	if (e.shiftKey) parts.push("shift");
	if (isMac ? e.ctrlKey : false) parts.push("ctrl");
	if (e.altKey) parts.push("alt");
	parts.push(key.toLowerCase());

	return parts.join("+");
}

/**
 * Check if a KeyboardEvent matches a serialized shortcut string.
 */
export function matchesShortcut(e: KeyboardEvent, shortcut: string): boolean {
	const recorded = eventToShortcut(e);
	return recorded === shortcut || (!isMac && recorded === shortcut.replace(/^ctrl\+/, "mod+"));
}

/**
 * Format a shortcut string for display.
 * "mod+shift+n" → "⌘ ⇧ N" (Mac) or "Ctrl ⇧ N" (Windows)
 */
export function formatShortcut(shortcut: string): string {
	const parts = shortcut.split("+");
	const display: string[] = [];

	for (const part of parts) {
		switch (part) {
			case "mod":
				display.push(modKey);
				break;
			case "shift":
				display.push(shiftKey);
				break;
			case "alt":
				display.push(altKey);
				break;
			case "ctrl":
				display.push(ctrlKey);
				break;
			default:
				display.push(part.toUpperCase());
				break;
		}
	}

	return display.join(" ");
}

/**
 * Format shortcut into individual key parts for rendering as key caps.
 */
export function shortcutParts(shortcut: string): string[] {
	const parts = shortcut.split("+");
	return parts.map((part) => {
		switch (part) {
			case "mod":
				return modKey;
			case "shift":
				return shiftKey;
			case "alt":
				return altKey;
			case "ctrl":
				return ctrlKey;
			default:
				return part.toUpperCase();
		}
	});
}
