import type { SessionInfo } from "@shared/store/atoms";
import { describe, expect, it } from "vitest";
import { projectSidebarConversations, sidebarConversationIdentity } from "./sidebar-conversation-projection";

function session(id: string, modifiedAt: number): SessionInfo {
	return { id, path: `C:/sessions/${id}.jsonl`, cwd: "C:/project", firstMessage: id, modifiedAt };
}

describe("projectSidebarConversations", () => {
	it("lists ordinary conversations newest first, with no team grouping", () => {
		const result = projectSidebarConversations([session("older", 1), session("newer", 2)]);

		expect(result.map((item) => item.id)).toEqual(["newer", "older"]);
		expect(result.every((item) => item.kind === "conversation")).toBe(true);
	});

	it("labels a conversation with its first message unless a label is supplied", () => {
		const [item] = projectSidebarConversations([session("hello", 1)]);

		expect(sidebarConversationIdentity(item!, {})).toEqual({
			key: "conversation:C:/sessions/hello.jsonl",
			label: "hello",
		});
		expect(sidebarConversationIdentity(item!, { conversationLabel: "Renamed" }).label).toBe("Renamed");
	});
});
