import { describe, expect, it } from "vitest";
import { displayBoardPosts } from "./swarm-board-post-display";

const label = (intent: string) => ({ question: "问", inform: "告知" })[intent] ?? intent;

describe("displayBoardPosts", () => {
	it("shows each post as its author, intent and number above the text", () => {
		const text = [
			'<board_post seq="4" from="@coordinator" intent="question">',
			"你负责的区间：37500000 到 49999999。",
			"</board_post>",
			"",
			'<board_post seq="7" from="@api" intent="inform">',
			"接口改好了",
			"</board_post>",
		].join("\n");
		expect(displayBoardPosts(text, label)).toBe(
			"@coordinator · 问 · #4\n你负责的区间：37500000 到 49999999。\n\n@api · 告知 · #7\n接口改好了",
		);
	});

	it("leaves text without posts untouched", () => {
		expect(displayBoardPosts("继续你的工作", label)).toBe("继续你的工作");
	});
});
