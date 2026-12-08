// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const routeState = vi.hoisted(() => ({
	tab: "environment",
	search: {} as Record<string, unknown>,
	listeners: new Set<() => void>(),
	update(next: { tab?: string; search?: Record<string, unknown> }) {
		if (next.tab !== undefined) this.tab = next.tab;
		if (next.search !== undefined) this.search = next.search;
		for (const listener of this.listeners) listener();
	},
}));

const TRANSLATIONS: Record<string, string> = {
	title: "设置",
	betaBadge: "Beta",
	groupGeneral: "常规",
	groupAi: "AI 与知识",
	groupWorkspace: "工作区与交互",
	groupConnectivity: "连接与集成",
	groupSystem: "系统与环境",
	groupExtensions: "扩展",
	tabGeneral: "通用设置",
	tabEnvironment: "环境与网络",
	tabPermissions: "安全与权限",
	tabStorage: "存储空间",
	tabExtensions: "更多选项",
	"section_general-network": "网络代理",
	"settingsSearchKeywords.general-network": "proxy http socks5",
	"settingsSearch.trigger": "搜索设置…",
	"settingsSearch.title": "搜索设置",
	"settingsSearch.placeholder": "搜索设置项…",
	"settingsSearch.empty": "没有找到匹配的设置项",
	"settingsSearch.emptyHint": "试试换个关键词",
	"settingsSearch.loading": "加载中",
	"settingsSearch.actionsLabel": "设置搜索操作",
	"settingsSearch.hintSelect": "前往",
	"settingsSearch.hintClose": "关闭",
	"settingsSearch.overflow": "还有更多",
	"actions.back": "返回",
};

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string) => TRANSLATIONS[key] ?? key,
	}),
}));

vi.mock("@shared/hooks/useNarrowScreen", () => ({
	useNarrowScreen: () => false,
}));

vi.mock("./settings-tab-loaders", () => ({
	prefetchSettingsTab: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
	useParams: () => ({ tab: routeState.tab }),
	useSearch: () => routeState.search,
	useRouter: () => ({ history: { back: vi.fn() } }),
	useNavigate: () => (opts: { params?: { tab?: string }; search?: Record<string, unknown> }) => {
		routeState.update({ tab: opts.params?.tab, search: opts.search ?? {} });
	},
}));

const { SettingsSidebar } = await import("./SettingsSidebar");
const { SettingsSearchMenu } = await import("../search/SettingsSearchMenu");
const { useSettingsPageModel } = await import("./useSettingsPageModel");

function SettingsShellHarness() {
	const [, setTick] = useState(0);
	const model = useSettingsPageModel();
	// 订阅模拟路由更新，模拟 TanStack Router 参数变化后的重渲染。
	if (!routeState.listeners.size) {
		routeState.listeners.add(() => setTick((n) => n + 1));
	}

	return (
		<div>
			<SettingsSidebar model={model} />
			<SettingsSearchMenu
				open={model.searchOpen}
				onClose={model.onCloseSearch}
				extensions={model.searchExtensions}
				onSelectSection={model.onSelectSection}
				onSelectTab={model.onSelectTab}
				onSelectExtension={model.onSelectNavigationChild}
			/>
		</div>
	);
}

afterEach(() => {
	cleanup();
	localStorage.clear();
	routeState.tab = "environment";
	routeState.search = {};
	routeState.listeners.clear();
});

describe("useSettingsPageModel · 分组展开与同 Tab 导航", () => {
	it("在当前标签手动折叠分组后保持收起，再通过设置搜索选到同标签下的设置项时重新展开分组", async () => {
		const user = userEvent.setup();
		render(
			<Provider store={createStore()}>
				<SettingsShellHarness />
			</Provider>,
		);

		const systemGroupToggle = screen.getByRole("button", { name: "系统与环境" });
		expect(systemGroupToggle.getAttribute("aria-expanded")).toBe("true");
		expect(screen.getByRole("button", { name: "环境与网络" })).toBeTruthy();

		// 1. 手动折叠「系统与环境」，应保持收起状态。
		await user.click(systemGroupToggle);
		expect(systemGroupToggle.getAttribute("aria-expanded")).toBe("false");
		expect(screen.queryByRole("button", { name: "环境与网络" })).toBeNull();

		// 2. 通过设置搜索选择同标签（environment）下的「网络代理」。
		await user.click(screen.getByRole("button", { name: /搜索设置/ }));
		const dialog = screen.getByRole("dialog", { name: "搜索设置" });
		const input = within(dialog).getByRole("combobox", { name: "搜索设置" });
		await user.type(input, "proxy");
		await user.click(within(dialog).getByRole("option", { name: /网络代理/ }));

		// 3. 目标分组应自动展开，「环境与网络」侧栏项重新可见。
		expect(systemGroupToggle.getAttribute("aria-expanded")).toBe("true");
		expect(screen.getByRole("button", { name: "环境与网络" })).toBeTruthy();
	});
});
