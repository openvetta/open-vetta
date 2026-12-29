import type { AgentMessage } from "@vetta/agent-core";
import { describe, expect, it } from "vitest";
import { memoizeMessageMeasure } from "../src/model-context/message-measure.js";

function user(text: string): Extract<AgentMessage, { role: "user" }> {
	return { role: "user", content: [{ type: "text", text }], timestamp: 1 };
}

describe("memoizeMessageMeasure", () => {
	it("measures a message once however often the history is read", () => {
		let measured = 0;
		const read = memoizeMessageMeasure(() => {
			measured += 1;
			return 7;
		});
		const history = [user("a"), user("b")];
		for (let round = 0; round < 5; round += 1) for (const message of history) expect(read(message)).toBe(7);
		expect(measured).toBe(2);
	});

	it("measures again after the content is replaced or extended in place", () => {
		const read = memoizeMessageMeasure((message) => JSON.stringify(message).length);
		const message = user("a");
		const first = read(message);
		const block = Array.isArray(message.content) ? message.content[0] : undefined;
		if (block?.type !== "text") throw new Error("Missing text fixture");
		block.text += "bc";
		expect(read(message)).toBe(first + 2);
		message.content = "replaced";
		expect(read(message)).toBe(JSON.stringify(message).length);
	});
});
