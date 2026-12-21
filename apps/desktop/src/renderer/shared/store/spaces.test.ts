// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { forgetRemovedConversationPaths, readSpaces, spaceShowsSiblingProjects } from "./spaces";

const icon = { kind: "solar" as const, value: "code" as const };

describe("spaces store: sibling project switch", () => {
	it("is on unless explicitly turned off", () => {
		expect(spaceShowsSiblingProjects({})).toBe(true);
		expect(spaceShowsSiblingProjects({ siblingProjects: true })).toBe(true);
		expect(spaceShowsSiblingProjects({ siblingProjects: false })).toBe(false);
	});

	it("keeps an explicit off and drops anything else when reading stored spaces", () => {
		const state = readSpaces({
			spaces: [
				{ id: "a", name: "A", icon, siblingProjects: false },
				{ id: "b", name: "B", icon, siblingProjects: true },
				{ id: "c", name: "C", icon, siblingProjects: "no" },
				{ id: "d", name: "D", icon },
			],
		});
		expect(state.spaces).toEqual([
			{ id: "a", name: "A", icon, siblingProjects: false },
			{ id: "b", name: "B", icon },
			{ id: "c", name: "C", icon },
			{ id: "d", name: "D", icon },
		]);
	});
});

describe("spaces store: 清理已删除会话的引用", () => {
	const deletedPath = "/conversation/.vetta/sessions/deleted.conversation.jsonl";
	const keptPath = "/conversation/.vetta/sessions/kept.conversation.jsonl";
	const state = readSpaces({
		spaces: [{ id: "work", name: "Work", icon }],
		conversations: { [deletedPath]: "work", [keptPath]: "work" },
		locations: {
			main: { kind: "conversation", path: deletedPath, cwd: "/conversation/sub-a" },
			work: { kind: "conversation", path: keptPath, cwd: "/conversation/sub-b" },
		},
	});

	it("移除指向已删除会话的位置与空间归属，保留其它会话", () => {
		const next = forgetRemovedConversationPaths(state, new Set([deletedPath]));

		expect(next.locations).toEqual({
			work: { kind: "conversation", path: keptPath, cwd: "/conversation/sub-b" },
		});
		expect(next.conversations).toEqual({ [keptPath]: "work" });
		// 不涉及删除时返回同一引用，避免无意义的持久化写入。
		expect(forgetRemovedConversationPaths(state, new Set(["/other.jsonl"]))).toBe(state);
	});
});
