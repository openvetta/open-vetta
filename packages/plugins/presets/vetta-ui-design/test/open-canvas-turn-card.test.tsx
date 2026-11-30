// @vitest-environment jsdom
/**
 * 「打开画布」turn 卡：切入会话不再自动展开画布，入口由这张卡给出。只在这个会话做过设计、
 * 画布又不在用户眼前时出现；打开改版前的老会话同样要出现（判断取自对话记录）。
 */
import type { ConversationMessage, PluginContext } from "@vetta-org/plugin-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
	conversation: { id: "session-1" as string | null, cwd: "/work" as string | null },
	messages: [] as ConversationMessage[],
	openCanvasFor: vi.fn(),
}));
vi.mock("@vetta-org/plugin-sdk", () => ({
	useTranslation: () => ({ t: (key: string, params?: Record<string, string>) => (params?.name ? `${key}:${params.name}` : key) }),
	useActiveConversation: () => state.conversation,
	useConversationMessages: () => state.messages,
}));
vi.mock("../src/header/canvas-header-action", () => ({
	designName: (path: string) => path.split("/").pop()?.replace(/\.vetd$/, "") ?? path,
	openCanvasFor: state.openCanvasFor,
}));

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setCanvasVisibility } from "../src/canvas/design-runtime";
import { setPluginCtx } from "../src/plugin-context";
import { OpenCanvasTurnCard } from "../src/turn-card/OpenCanvasTurnCard";
import { resetDesignPaths, setDesignPaths } from "../src/vetd/design-presence";
import { rememberSessionDesign, resetSessionDesignsForTest } from "../src/vetd/design-target";
import { sessionDidDesignWork } from "../src/vetd/design-work";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = (id: string, toolNames?: string[]): ConversationMessage => ({
	id,
	role: "assistant",
	text: "",
	...(toolNames ? { toolNames } : {}),
});

let host: HTMLDivElement;
let root: Root;
function render(): HTMLDivElement {
	act(() => root.render(<OpenCanvasTurnCard />));
	return host;
}

beforeEach(() => {
	setPluginCtx({ plugin: { iconUrl: undefined } } as unknown as PluginContext);
	state.conversation = { id: "session-1", cwd: "/work" };
	state.messages = [];
	state.openCanvasFor.mockReset();
	resetDesignPaths();
	resetSessionDesignsForTest();
	setCanvasVisibility("/work", false);
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
});

it("做过设计的老会话（改版前的记录，插件没有另存任何状态）也显示入口", () => {
	state.messages = [message("u"), message("a1", ["vetd_create", "write"]), message("a2", ["read"])];
	setDesignPaths("/work", ["/work/landing.vetd"]);

	const card = render();

	expect(card.textContent).toBe("landingheader.openCanvas");
	// 只有一份设计：没有下拉箭头。
	expect(card.querySelectorAll("button")).toHaveLength(1);
	act(() => card.querySelector("button")?.click());
	expect(state.openCanvasFor).toHaveBeenCalledWith("/work", "/work/landing.vetd");
});

it("在有设计稿的仓库里写代码的会话不显示（入口留给顶栏）", () => {
	state.messages = [message("a1", ["read", "edit", "bash"])];
	setDesignPaths("/work", ["/work/landing.vetd"]);
	expect(render().textContent).toBe("");
});

it("画布就在眼前时隐藏，收起后重新出现", () => {
	state.messages = [message("a1", ["vetd_screenshot"])];
	act(() => setCanvasVisibility("/work", true));
	expect(render().textContent).toBe("");

	act(() => setCanvasVisibility("/work", false));
	expect(host.textContent).toContain("header.openCanvas");
});

it("别的项目的画布开着不影响这个会话的入口", () => {
	state.messages = [message("a1", ["vetd_status"])];
	act(() => setCanvasVisibility("/other", true));
	expect(render().textContent).toContain("header.openCanvas");
});

const menuItems = () => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
const chooser = () => host.querySelector<HTMLButtonElement>('button[aria-label="turnCard.openCanvas.choose"]');

it("多份设计时点主按钮打开这个会话自己的那份，箭头展开全部设计并标出当前那份", () => {
	state.messages = [message("a1", ["vetd_create"])];
	setDesignPaths("/work", ["/work/a.vetd", "/work/b.vetd"]);
	rememberSessionDesign("session-1", "/work/b.vetd");
	const card = render();

	expect(card.textContent).toContain("b");
	act(() => card.querySelector("button")?.click());
	expect(state.openCanvasFor).toHaveBeenLastCalledWith("/work", "/work/b.vetd");

	act(() => chooser()?.click());
	expect(menuItems().map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([
		["a", "false"],
		["b", "true"],
	]);
	act(() => menuItems()[0]?.click());
	expect(state.openCanvasFor).toHaveBeenLastCalledWith("/work", "/work/a.vetd");
	expect(menuItems()).toHaveLength(0);
});

it("多份设计又没有记录时，点主按钮直接展开列表让用户挑，不盲开", () => {
	state.messages = [message("a1", ["vetd_create"])];
	setDesignPaths("/work", ["/work/a.vetd", "/work/b.vetd"]);
	const card = render();

	expect(card.textContent).toBe("header.openCanvas");
	act(() => card.querySelector("button")?.click());
	expect(state.openCanvasFor).not.toHaveBeenCalled();
	expect(menuItems().map((item) => item.textContent)).toEqual(["a", "b"]);
});

it("按 Esc 或点别处收起下拉", () => {
	state.messages = [message("a1", ["vetd_create"])];
	setDesignPaths("/work", ["/work/a.vetd", "/work/b.vetd"]);
	render();

	act(() => chooser()?.click());
	act(() => {
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
	});
	expect(menuItems()).toHaveLength(0);

	act(() => chooser()?.click());
	act(() => {
		document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
	});
	expect(menuItems()).toHaveLength(0);
});

it("子目录里的同名设计在下拉里带上所在目录", () => {
	state.messages = [message("a1", ["vetd_create"])];
	setDesignPaths("/work", ["/work/landing.vetd", "/work/docs/landing.vetd"]);
	render();

	act(() => chooser()?.click());
	expect(menuItems().map((item) => item.textContent)).toEqual(["landing/work/docs", "landing"]);
});

it("设计稿都删掉了就不显示", () => {
	state.messages = [message("a1", ["vetd_create"])];
	setDesignPaths("/work", []);
	expect(render().textContent).toBe("");
});

it("只看过画布、没调用过设计工具不算做过设计", () => {
	expect(sessionDidDesignWork([message("a1", ["read"]), message("u")])).toBe(false);
	expect(sessionDidDesignWork([message("a1", ["vetd_notes"]), message("a2")])).toBe(true);
	// 旧宿主不带 toolNames：判断为没做过，不显示卡片，也不报错。
	expect(sessionDidDesignWork([message("a1"), message("a2")])).toBe(false);
});
