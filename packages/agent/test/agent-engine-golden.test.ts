import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ToolCall } from "@vetta/ai";
import { describe, expect, it } from "vitest";
import {
	canonicalMessages,
	createAssistantMessage,
	createUserMessage,
	modelResponse,
	modernTool,
	runModern,
} from "./support/engine-golden-fixtures.js";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "engine-golden");

function fixture(name: string): unknown {
	return JSON.parse(readFileSync(join(fixtureDir, `${name}.json`), "utf8"));
}

describe("agent engine canonical golden fixtures", () => {
	it("preserves the text-only conversation outcome", async () => {
		const output = createAssistantMessage([{ type: "text", text: "hello" }]);
		const modern = await runModern([modelResponse(output)]);

		expect(canonicalMessages(modern.messages.slice(1))).toEqual(fixture("text-only"));
		expect(modern.status).toBe("completed");
	});

	it("preserves tool execution and model-visible tool results", async () => {
		const call: ToolCall = { type: "toolCall", id: "call-1", name: "echo", arguments: { value: "hello" } };
		const first = createAssistantMessage([call], "toolUse");
		const second = createAssistantMessage([{ type: "text", text: "done" }]);
		let executions = 0;
		const modern = await runModern([modelResponse(first), modelResponse(second)], {
			tool: modernTool(() => {
				executions += 1;
			}),
		});

		expect(canonicalMessages(modern.messages.slice(1))).toEqual(fixture("tool-call-and-result"));
		expect(modern.toolCalls).toBe(1);
		expect(executions).toBe(1);
	});

	it("preserves steering interruption and skipped tool results", async () => {
		const first = createAssistantMessage(
			[
				{ type: "toolCall", id: "call-1", name: "echo", arguments: { value: "one" } },
				{ type: "toolCall", id: "call-2", name: "echo", arguments: { value: "two" } },
			],
			"toolUse",
		);
		const second = createAssistantMessage([{ type: "text", text: "redirected" }]);
		const steering = createUserMessage("change direction");
		let executions = 0;
		const modern = await runModern([modelResponse(first), modelResponse(second)], {
			tool: modernTool(() => {
				executions += 1;
			}),
			// 新 Engine 在首个工具启动前多收一次 steering，插话仍落在第一个工具之后。
			steering: [[], [], [steering], []],
		});

		expect(canonicalMessages(modern.messages.slice(1))).toEqual(fixture("steering-interruption"));
		expect(executions).toBe(1);
	});

	it("preserves continuation ordering after a natural stop", async () => {
		const first = createAssistantMessage([{ type: "text", text: "first" }]);
		const second = createAssistantMessage([{ type: "text", text: "continued" }]);
		const continuation = createUserMessage("continue");
		const modern = await runModern([modelResponse(first), modelResponse(second)], {
			continuation: [[continuation], []],
		});

		expect(canonicalMessages(modern.messages.slice(1))).toEqual(fixture("continuation-after-stop"));
		expect(modern.modelCalls).toBe(2);
	});
});
