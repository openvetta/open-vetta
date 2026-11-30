// @vitest-environment jsdom
import type { ChatConversationItem } from "@shared/store/atoms";
import { describe, expect, it } from "vitest";
import { toPluginConversationMessage } from "./plugin-host-bridge";

function agent(id: string, toolNames: string[], text = ""): ChatConversationItem {
	return {
		kind: "agent",
		id,
		role: "assistant",
		phase: "completed",
		text,
		timestamp: 1,
		blocks: [
			{ type: "text", text },
			...toolNames.map((toolName, index) => ({
				type: "tool_call" as const,
				toolCallId: `${id}-${index}`,
				toolName,
				args: {},
				status: "success" as const,
			})),
		],
	} as unknown as ChatConversationItem;
}

describe("插件看到的对话消息", () => {
	// 打开历史会话时消息同样从会话文件还原出工具调用，插件据此判断「这个会话做过设计」。
	it("助手消息带上调用过的工具名，去重并保持首次出现顺序", () => {
		expect(
			toPluginConversationMessage(agent("a1", ["vetd_create", "write", "vetd_create", "vetd_screenshot"])),
		).toEqual({
			id: "a1",
			role: "assistant",
			text: "",
			timestamp: 1,
			toolNames: ["vetd_create", "write", "vetd_screenshot"],
		});
	});

	it("没有调用工具的消息不带 toolNames，与旧版本的形状一致", () => {
		const user = {
			kind: "user",
			id: "u1",
			role: "user",
			text: "画个登录页",
			timestamp: 1,
		} as unknown as ChatConversationItem;
		expect(toPluginConversationMessage(user)).toEqual({ id: "u1", role: "user", text: "画个登录页", timestamp: 1 });
		expect(toPluginConversationMessage(agent("a2", [], "好的"))).not.toHaveProperty("toolNames");
	});

	it("时间线事件不进插件消息", () => {
		expect(toPluginConversationMessage({ kind: "event", id: "e1" } as unknown as ChatConversationItem)).toBeNull();
	});

	// 流式输出时对话流频繁更新，没变的消息保持同一对象：映射结果也要复用，不必重扫工具调用。
	it("同一个消息对象只映射一次，变了的消息才重算", () => {
		const stable = agent("a3", ["vetd_status"]);
		const first = toPluginConversationMessage(stable);
		expect(toPluginConversationMessage(stable)).toBe(first);
		const updated = agent("a3", ["vetd_status", "vetd_screenshot"]);
		expect(toPluginConversationMessage(updated)).not.toBe(first);
		expect(toPluginConversationMessage(updated)?.toolNames).toEqual(["vetd_status", "vetd_screenshot"]);
	});
});
