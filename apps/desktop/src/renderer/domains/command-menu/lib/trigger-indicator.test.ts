import { describe, expect, it } from "vitest";
import type { CommandMenuSessionActivity } from "./sources";
import { resolveCommandMenuTriggerIndicator } from "./trigger-indicator";

function activity(partial: Partial<CommandMenuSessionActivity> = {}): CommandMenuSessionActivity {
	return {
		runningPaths: new Set(),
		waitingPaths: new Map(),
		attentionPaths: new Set(),
		...partial,
	};
}

describe("resolveCommandMenuTriggerIndicator", () => {
	it("shows nothing when no session is active", () => {
		expect(resolveCommandMenuTriggerIndicator(activity())).toBeUndefined();
	});

	it("shows running while any session is in progress", () => {
		expect(resolveCommandMenuTriggerIndicator(activity({ runningPaths: new Set(["/a"]) }))).toBe("running");
	});

	it("lets a finished-but-unseen session outrank running ones", () => {
		const result = resolveCommandMenuTriggerIndicator(
			activity({ runningPaths: new Set(["/a"]), attentionPaths: new Set(["/b"]) }),
		);
		expect(result).toBe("unread");
	});

	it("does not count a still-running session in attention as unread", () => {
		const result = resolveCommandMenuTriggerIndicator(
			activity({ runningPaths: new Set(["/a"]), attentionPaths: new Set(["/a"]) }),
		);
		expect(result).toBe("running");
	});

	it("puts sessions waiting for the user above everything else", () => {
		const result = resolveCommandMenuTriggerIndicator(
			activity({
				runningPaths: new Set(["/a"]),
				attentionPaths: new Set(["/b", "/c"]),
				waitingPaths: new Map([["/c", 1]]),
			}),
		);
		expect(result).toBe("waiting");
	});

	it("ignores waiting entries whose pending count dropped to zero", () => {
		const result = resolveCommandMenuTriggerIndicator(
			activity({ waitingPaths: new Map([["/a", 0]]), attentionPaths: new Set(["/a"]) }),
		);
		expect(result).toBe("unread");
	});
});
