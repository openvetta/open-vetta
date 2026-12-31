// @vitest-environment jsdom
/**
 * 「制作我的插件」从能力页入口到新会话页：想法预填进输入框，独立项目已选好但还没有落盘。
 */
import { i18n, initI18n } from "@shared/i18n";
import { defaultConversationCwdAtom, newSessionProjectRequestAtom } from "@shared/store/project-atoms";
import { loadSessionInputDraft, newSessionInputDraftKey, prefillNewSessionInputDraft } from "@shared/store/session-input-draft";
import { selectedSpaceAtom } from "@shared/store/spaces";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNewSessionProjectSelection } from "../../conversation/components/new-session/project-selector/useNewSessionProjectSelection";
import { nextPluginProjectName, pluginProjectName } from "../lib/plugin-creation-request";
import { type AbilitiesModel, EMPTY_ABILITY_FILTER } from "../types";

/** 用户当前停在哪个页面；null 表示还在能力页。 */
let location: unknown = null;
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => (target: unknown) => {
		location = target;
	},
}));
vi.mock("./AbilitiesBanner", () => ({ AbilitiesBanner: () => null }));
vi.mock("./AbilityMcpDialogs", () => ({ AbilityMcpDialogs: () => null }));
vi.mock("@shared/tour", () => ({ CapabilitiesTour: () => null }));

const { AbilitiesPageView } = await import("./AbilitiesPageView");
const { PageHeaderSlots } = await import("./page-header-slots.test-support");

const CWD = "/home/u/conversation";
const NEW_SESSION_PAGE = { to: "/new-session/$cwd", params: { cwd: encodeURIComponent(CWD) } };
const store = getDefaultStore();
let readConfig: () => Promise<unknown>;

const model = {
	scope: "discover",
	filter: EMPTY_ABILITY_FILTER,
	groups: [],
	items: [],
	allItems: [],
	errors: [],
	typeCounts: {},
	categories: [],
	category: null,
	bannerIcons: [],
	searchQuery: "",
	batchUpdate: { availableCount: 0, phase: "idle", open: false, rows: [], finishedCount: 0 },
} as unknown as AbilitiesModel;

const draft = (): string => loadSessionInputDraft(newSessionInputDraftKey(CWD, store.get(selectedSpaceAtom))).text;

function openStage(): void {
	render(
		<>
			<PageHeaderSlots />
			<AbilitiesPageView model={model} />
		</>,
	);
	fireEvent.click(screen.getByRole("button", { name: "制作我的插件" }));
}

beforeEach(async () => {
	initI18n();
	await i18n.changeLanguage("zh");
	location = null;
	store.set(defaultConversationCwdAtom, CWD);
	store.set(newSessionProjectRequestAtom, null);
	prefillNewSessionInputDraft(CWD, "");
	readConfig = async () => ({ projects: [], archivedProjects: [] });
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: { config: { get: () => readConfig() } },
	});
});
afterEach(cleanup);

describe("制作我的插件", () => {
	it("选一个例子改几个字，开始后进入预填好、带独立项目的新对话", async () => {
		readConfig = async () => ({
			projects: [{ path: "/w/番茄钟", name: "改过名的插件" }],
			archivedProjects: [{ path: "/w/other", name: "番茄钟-2" }],
		});
		openStage();
		const start = screen.getByRole("button", { name: "开始制作" }) as HTMLButtonElement;
		expect(start.disabled).toBe(true);

		fireEvent.click(screen.getByRole("button", { name: /番茄钟/ }));
		const idea = screen.getByRole("textbox", { name: "你的想法" }) as HTMLTextAreaElement;
		expect(idea.value).toContain("番茄钟");
		expect((screen.getByRole("textbox", { name: "名称" }) as HTMLInputElement).value).toBe("番茄钟");
		fireEvent.change(idea, { target: { value: "做一个番茄钟，25 分钟一轮" } });
		fireEvent.click(start);

		await waitFor(() => expect(location).toEqual(NEW_SESSION_PAGE));
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(draft()).toBe("@skill:plugin-dev 帮我做一个 Vetta 插件：做一个番茄钟，25 分钟一轮\n名称：番茄钟");

		const page = renderHook(() => useNewSessionProjectSelection(CWD));
		expect(page.result.current.selection).toEqual({ kind: "pending-create", name: "番茄钟-3" });
		page.unmount();
		// 只生效一次：之后再开新对话不该还带着它。
		expect(renderHook(() => useNewSessionProjectSelection(CWD)).result.current.selection).toBeNull();
	});

	it("名称里的符号原样告诉 Agent，只在项目名里去掉", async () => {
		openStage();
		fireEvent.change(screen.getByRole("textbox", { name: "你的想法" }), { target: { value: "算折扣" } });
		fireEvent.change(screen.getByRole("textbox", { name: "名称" }), { target: { value: "打折 50%?" } });
		fireEvent.click(screen.getByRole("button", { name: "开始制作" }));
		await waitFor(() => expect(location).toEqual(NEW_SESSION_PAGE));
		expect(draft()).toBe("@skill:plugin-dev 帮我做一个 Vetta 插件：算折扣\n名称：打折 50%?");
		expect(store.get(newSessionProjectRequestAtom)?.name).toBe("打折 50");
	});

	it("读不到项目列表也能开始，没发出的草稿保留在后面", async () => {
		readConfig = async () => {
			throw new Error("offline");
		};
		prefillNewSessionInputDraft(CWD, "写到一半的话");
		openStage();
		fireEvent.change(screen.getByRole("textbox", { name: "你的想法" }), { target: { value: "待办" } });
		fireEvent.click(screen.getByRole("button", { name: "开始制作" }));
		await waitFor(() => expect(location).toEqual(NEW_SESSION_PAGE));
		expect(draft()).toBe("@skill:plugin-dev 帮我做一个 Vetta 插件：待办\n\n写到一半的话");
	});

	it("改为制作技能时带上想法，不建项目", () => {
		openStage();
		fireEvent.change(screen.getByRole("textbox", { name: "你的想法" }), { target: { value: "写周报" } });
		fireEvent.click(screen.getByRole("button", { name: "改为制作技能" }));
		expect(location).toEqual(NEW_SESSION_PAGE);
		expect(draft()).toBe("@skill:create-skill 帮我做一个技能：写周报");
		expect(store.get(newSessionProjectRequestAtom)).toBeNull();
	});
});

describe("nextPluginProjectName", () => {
	it("没起名时用默认名，重名不分大小写", () => {
		expect(nextPluginProjectName("", [{ path: "C:\\work\\demo" }])).toBe("my-plugin");
		expect(nextPluginProjectName("Focus Timer", [{ path: "C:\\work\\focus timer" }])).toBe("Focus Timer-2");
	});
});

describe("pluginProjectName", () => {
	it.each([
		["番茄 钟", "番茄 钟"],
		["C# 助手", "C 助手"],
		["a/b\\c", "a b c"],
		["  ../隐藏. ", "隐藏"],
		["🍅", "my-plugin"],
		["---", "my-plugin"],
		["CON", "my-plugin"],
	])("%j → %j", (name, expected) => {
		expect(pluginProjectName(name)).toBe(expected);
	});
});
