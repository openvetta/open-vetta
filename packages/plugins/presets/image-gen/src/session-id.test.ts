import { describe, expect, it } from "vitest";
import { sessionIdFromPath } from "./session-id";

const ID = "e112ff41-e748-41e2-a3e6-86480476da37";
const ENCODED = "ZTExMmZmNDEtZTc0OC00MWUyLWEzZTYtODY0ODA0NzZkYTM3";

describe("sessionIdFromPath", () => {
	it.each([
		`/Users/u/.vetta/conversation/${ENCODED}.conversation.jsonl`,
		`C:\\Users\\u\\.vetta\\conversation\\${ENCODED}.conversation.jsonl`,
		`/Users/u/.vetta/agent/sessions/2026-01-02T03-04-05-678Z_${ID}.jsonl`,
	])("识别当前与旧版会话文件：%s", (path) => {
		expect(sessionIdFromPath(path)).toBe(ID);
	});

	it("还原非 UUID 的会话 id", () => {
		const encoded = Buffer.from("会话-1?>", "utf8").toString("base64url");
		expect(sessionIdFromPath(`/c/${encoded}.conversation.jsonl`)).toBe("会话-1?>");
	});

	it("没有会话或文件名无法识别时返回 undefined", () => {
		expect(sessionIdFromPath(null)).toBeUndefined();
		expect(sessionIdFromPath("/c/%%%.conversation.jsonl")).toBeUndefined();
		// 目录里的 UUID 不是会话 id
		expect(sessionIdFromPath(`/worktrees/${ID}/notes.jsonl`)).toBeUndefined();
	});
});
