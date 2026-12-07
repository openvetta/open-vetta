// @vitest-environment jsdom
import { type ChatConversationItem, chatMessagesAtom, pluginConversationOverrideAtom } from "@shared/store/atoms";
import { getDefaultStore } from "jotai";
import { describe, expect, it } from "vitest";
import { pluginHostBridge, toPluginConversationMessage } from "./plugin-host-bridge";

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

describe("一次性读最近的消息", () => {
	function user(id: string, text: string): ChatConversationItem {
		return { kind: "user", id, role: "user", text, timestamp: 1 } as unknown as ChatConversationItem;
	}

	it("按原顺序返回，limit 只留最后几条，时间线事件不占名额", () => {
		getDefaultStore().set(chatMessagesAtom, [
			user("u1", "第一句"),
			agent("a1", [], "回一"),
			{ kind: "event", id: "e1" } as unknown as ChatConversationItem,
			user("u2", "第二句"),
		]);
		const read = pluginHostBridge.conversation.getMessages;
		expect(read().map((message) => message.id)).toEqual(["u1", "a1", "u2"]);
		expect(read({ limit: 2 }).map((message) => message.text)).toEqual(["回一", "第二句"]);
		getDefaultStore().set(chatMessagesAtom, []);
		expect(read({ limit: 2 })).toEqual([]);
	});

	// 团队页上 chatMessagesAtom 还是之前那个单智能体会话的，插件不能把它当成团队的对话。
	it("团队会话挂着时读团队自己的对话流，新会话页（没有对话流）读到空", () => {
		const store = getDefaultStore();
		store.set(chatMessagesAtom, [user("old", "上一个单智能体会话")]);
		store.set(pluginConversationOverrideAtom, {
			id: "team-1",
			cwd: "/repo",
			readItems: () => [user("t1", "团队里说的话"), agent("t2", [], "负责人回复")],
		});
		const read = pluginHostBridge.conversation.getMessages;
		expect(read({ limit: 6 }).map((message) => message.text)).toEqual(["团队里说的话", "负责人回复"]);

		store.set(pluginConversationOverrideAtom, { id: null, cwd: "/repo" });
		expect(read()).toEqual([]);

		store.set(pluginConversationOverrideAtom, null);
		expect(read().map((message) => message.id)).toEqual(["old"]);
		store.set(chatMessagesAtom, []);
	});
});
