// @vitest-environment jsdom
/** `vetd_create` 在对话里显示成设计卡片，不再把写给模型的 JSON 摆给用户看。 */
import type { PluginContext, PluginToolCallSlotToolCall } from "@vetta-org/plugin-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ cwd: "/work" as string | null }));
vi.mock("@vetta-org/plugin-sdk", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
	useActiveConversation: () => ({ id: "session-1", cwd: state.cwd }),
}));

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { takePendingDesignPath } from "../src/canvas/design-runtime";
import { setPluginCtx } from "../src/plugin-context";
import { CreatedDesignCard } from "../src/tool-call/CreatedDesignCard";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let openedTabs: string[];

const ARGS = { name: "Coffee", product: "mobile", brief: "coffee ordering", screens: ["首页", "下单"] };
const RESULT = JSON.stringify({
	ok: true,
	vetdPath: "/work/coffee.vetd",
	defaultFrameSize: { width: 402, height: 874 },
	direction: { mode: "app", propose: "MODEL-ONLY" },
	note: "MODEL-ONLY",
});

function show(call: Partial<PluginToolCallSlotToolCall>): string {
	const toolCall: PluginToolCallSlotToolCall = {
		toolCallId: "c1",
		toolName: "vetd_create",
		args: ARGS,
		status: "success",
		...call,
	};
	act(() => root.render(<CreatedDesignCard toolCall={toolCall} />));
	return host.textContent ?? "";
}

beforeEach(() => {
	state.cwd = "/work";
	openedTabs = [];
	setPluginCtx({
		plugin: {},
		ui: { setActivityTabVisible: () => {}, openActivityTab: (id: string) => openedTabs.push(id) },
	} as unknown as PluginContext);
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
});

it("从新建中到建好：先用参数里的信息，再换成实际结果，点按钮打开这份设计", () => {
	expect(show({ status: "pending" })).toBe(
		"CoffeetoolCall.create.creatingtoolCall.create.product.mobile · 390 × 844首页 · 下单",
	);
	expect(host.querySelector("button")).toBeNull();

	const text = show({ result: RESULT });
	expect(text).toContain("coffeetoolCall.create.created");
	expect(text).toContain("402 × 874");
	expect(text).not.toContain("MODEL-ONLY");

	act(() => host.querySelector("button")?.click());
	expect(takePendingDesignPath("/work")).toBe("/work/coffee.vetd");
	expect(openedTabs).toEqual(["canvas"]);
});

it("参数还没生成完时也能显示", () => {
	expect(show({ status: "pending", args: {} })).toBe("toolCall.create.creating");
});

it("工具以 ok: false 返回或宿主直接报错，都显示失败与原因，不给打开按钮", () => {
	expect(show({ result: JSON.stringify({ ok: false, error: "Pass `product`" }) })).toContain(
		"toolCall.create.failed",
	);
	expect(host.textContent).toContain("Pass `product`");
	expect(host.querySelector("button")).toBeNull();

	expect(show({ status: "error", isError: true, result: "Plugin tool timed out" })).toContain("Plugin tool timed out");
});

it("没有项目目录的地方（手机端）不给打开按钮", () => {
	state.cwd = null;
	expect(show({ result: RESULT })).toContain("toolCall.create.created");
	expect(host.querySelector("button")).toBeNull();
});
