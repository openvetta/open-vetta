// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const TRANSLATIONS: Record<string, string> = {
	groupGeneral: "常规",
	groupAi: "AI 与知识",
	groupWorkspace: "工作区与交互",
	groupConnectivity: "连接与集成",
	groupSystem: "系统与环境",
	groupExtensions: "扩展",
	tabGeneral: "通用设置",
	tabEnvironment: "环境与网络",
	tabPermissions: "安全与权限",
	tabExtensions: "更多选项",
	"section_general-network": "网络代理",
	"section_permissions-execution": "执行安全",
	"settingsSearchKeywords.general-network": "proxy http socks5",
	"settingsSearchKeywords.permissions-execution": "sandbox 沙盒",
	"settingsSearch.title": "搜索设置",
	"settingsSearch.placeholder": "搜索设置项…",
	"settingsSearch.empty": "没有找到匹配的设置项",
	"settingsSearch.emptyHint": "试试换个关键词",
	"settingsSearch.loading": "加载中",
	"settingsSearch.actionsLabel": "设置搜索操作",
	"settingsSearch.hintSelect": "前往",
	"settingsSearch.hintClose": "关闭",
	"settingsSearch.overflow": "还有更多",
};

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string) => TRANSLATIONS[key] ?? key,
	}),
}));

vi.mock("../components/settings-tab-loaders", () => ({
	prefetchSettingsTab: vi.fn(),
}));

const { SettingsSearchMenu } = await import("./SettingsSearchMenu");

function SearchHarness({ initialOpen = true }: { initialOpen?: boolean }) {
	const [open, setOpen] = useState(initialOpen);
	const [destination, setDestination] = useState("none");
	return (
		<div>
			<button type="button">背景按钮</button>
			<button type="button" onClick={() => setOpen(true)}>
				打开搜索
			</button>
			<output data-testid="open-state">{String(open)}</output>
			<output data-testid="destination">{destination}</output>
			<SettingsSearchMenu
				open={open}
				onClose={() => setOpen(false)}
				extensions={[{ key: "workspace:browser/console", label: "浏览器控制台", icon: "icon-[a]" }]}
				onSelectSection={(tab, section) => setDestination(`section:${tab}:${section}`)}
				onSelectTab={(tab) => setDestination(`tab:${tab}`)}
				onSelectExtension={(key) => setDestination(`ext:${key}`)}
			/>
		</div>
	);
}

afterEach(() => {
	cleanup();
});

describe("SettingsSearchMenu", () => {
	it("reuses CommandMenuView restricted to settings items without new-session actions, filters by keyword, and navigates", async () => {
		const user = userEvent.setup();
		render(<SearchHarness />);

		const input = screen.getByRole("combobox", { name: "搜索设置" });
		// 不展示全局面板的新会话按钮。
		expect(screen.queryByRole("button", { name: /新会话|new session/i })).toBeNull();

		await user.type(input, "proxy");
		expect(screen.getByText("网络代理")).toBeTruthy();
		expect(screen.getByText("环境与网络")).toBeTruthy();

		await user.click(screen.getByText("网络代理"));
		expect(screen.getByTestId("destination").textContent).toBe("section:environment:general-network");
		expect(screen.getByTestId("open-state").textContent).toBe("false");
	});

	it("opens installed plugin extension views from search results", async () => {
		const user = userEvent.setup();
		render(<SearchHarness />);

		await user.type(screen.getByRole("combobox", { name: "搜索设置" }), "控制台");
		await user.click(screen.getByText("控制台"));

		expect(screen.getByTestId("destination").textContent).toBe("ext:workspace:browser/console");
		expect(screen.getByTestId("open-state").textContent).toBe("false");
	});

	it("does not activate a result or close search when confirming an IME candidate with Enter", async () => {
		const user = userEvent.setup();
		render(<SearchHarness />);

		const input = screen.getByRole("combobox", { name: "搜索设置" });
		await user.type(input, "proxy");
		expect(screen.getByText("网络代理")).toBeTruthy();

		const composingEnter = new KeyboardEvent("keydown", {
			key: "Enter",
			bubbles: true,
			cancelable: true,
			isComposing: true,
		});
		fireEvent(input, composingEnter);

		expect(composingEnter.defaultPrevented).toBe(false);
		expect(screen.getByTestId("open-state").textContent).toBe("true");
		expect(screen.getByTestId("destination").textContent).toBe("none");

		await user.keyboard("{Enter}");
		expect(screen.getByTestId("open-state").textContent).toBe("false");
		expect(screen.getByTestId("destination").textContent).toBe("section:environment:general-network");
	});

	it("preserves native Enter activation for the focused Close button and non-selected result rows", async () => {
		const user = userEvent.setup();
		const { unmount } = render(<SearchHarness />);

		const closeButton = screen.getByRole("button", { name: /关闭/ });
		closeButton.focus();
		await user.keyboard("{Enter}");

		expect(screen.getByTestId("open-state").textContent).toBe("false");
		expect(screen.getByTestId("destination").textContent).toBe("none");
		unmount();

		render(<SearchHarness />);
		const networkOption = screen.getByRole("option", { name: /网络代理/ });
		expect(networkOption.getAttribute("aria-selected")).toBe("false");
		networkOption.focus();
		await user.keyboard("{Enter}");

		expect(screen.getByTestId("open-state").textContent).toBe("false");
		expect(screen.getByTestId("destination").textContent).toBe("section:environment:general-network");
	});

	it("contains Tab/Shift+Tab focus inside the modal and restores focus to the trigger when dismissed", async () => {
		const user = userEvent.setup();
		render(<SearchHarness initialOpen={false} />);

		const trigger = screen.getByRole("button", { name: "打开搜索" });
		const backgroundButton = screen.getByRole("button", { name: "背景按钮" });

		await user.click(trigger);
		const dialog = screen.getByRole("dialog", { name: "搜索设置" });
		const input = within(dialog).getByRole("combobox", { name: "搜索设置" });
		const closeButton = within(dialog).getByRole("button", { name: /关闭/ });

		await waitFor(() => expect(document.activeElement).toBe(input));

		await user.tab({ shift: true });
		expect(document.activeElement).toBe(closeButton);
		expect(dialog.contains(document.activeElement)).toBe(true);
		expect(document.activeElement).not.toBe(backgroundButton);

		await user.tab();
		expect(document.activeElement).toBe(input);

		await user.keyboard("{Escape}");
		expect(screen.getByTestId("open-state").textContent).toBe("false");
		expect(document.activeElement).toBe(trigger);
	});
});
