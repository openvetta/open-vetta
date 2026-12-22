// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SettingsSidebarView } from "@vetta-org/theme-ui/settings";

/** 渐隐状态合并到下一帧更新，断言前要等这一帧跑完。 */
async function scrollAndPaint(element: HTMLElement): Promise<void> {
	fireEvent.scroll(element);
	await new Promise((resolve) => requestAnimationFrame(resolve));
}

const GROUPS = [
	{
		key: "app",
		label: "应用",
		items: [{ key: "general", icon: "icon-[a]", iconBackgroundClass: "bg-settings-icon-1", label: "通用设置" }],
	},
	{
		key: "extensions",
		items: [
			{
				key: "extensions",
				icon: "icon-[b]",
				iconBackgroundClass: "bg-settings-icon-2",
				label: "更多选项",
				children: [
					{ key: "workspace:browser/console", icon: "icon-[c]", label: "浏览器操作" },
					{ key: "workspace:vetta-ui-design/gallery", icon: "icon-[d]", label: "设计" },
				],
			},
		],
	},
];

type SidebarOverrides = Partial<Parameters<typeof SettingsSidebarView>[0]>;

function renderSidebar(overrides: SidebarOverrides = {}) {
	const onSelectTab = vi.fn();
	const onSelectChild = vi.fn();
	const view = (extra: SidebarOverrides) => (
		<SettingsSidebarView
			activeTab="general"
			betaBadgeLabel="BETA"
			narrow={false}
			onSelectTab={onSelectTab}
			onSelectChild={onSelectChild}
			groups={GROUPS}
			{...overrides}
			{...extra}
		/>
	);
	const rendered = render(view({}));
	return {
		onSelectTab,
		onSelectChild,
		container: rendered.container,
		rerender: (extra: SidebarOverrides) => rendered.rerender(view(extra)),
	};
}

describe("SettingsSidebarView", () => {
	it("按分组渲染标题，没有标题的尾段不占标题行", () => {
		const { container } = renderSidebar();

		expect(screen.getByText("应用")).toBeTruthy();
		// 「更多选项」不归组：入口照旧在，但不应该多出一行空标题。
		expect(screen.getByText("更多选项")).toBeTruthy();
		expect(container.querySelectorAll("nav p")).toHaveLength(1);
	});

	it("侧栏不再渲染「设置」大标题，且彩色图标底跟着条目给出", () => {
		const { container } = renderSidebar();

		expect(screen.queryByRole("heading")).toBeNull();
		expect(container.querySelector(".bg-settings-icon-1")).toBeTruthy();
	});


	it("悬停或聚焦标签只预取代码，点击仍选择该标签", () => {
		const onTabIntent = vi.fn();
		const { onSelectTab } = renderSidebar({ onTabIntent });
		const settings = screen.getByRole("button", { name: "通用设置" });
		fireEvent.mouseEnter(settings);
		fireEvent.focus(settings);
		expect(onTabIntent).toHaveBeenCalledWith("general");
		expect(onSelectTab).not.toHaveBeenCalled();
		fireEvent.click(settings);
		expect(onSelectTab).toHaveBeenCalledWith("general");
	});

	it("选中该标签时清单跟着展开，点行即导航", async () => {
		const { onSelectTab, onSelectChild } = renderSidebar();

		expect(screen.queryByText("浏览器操作")).toBeNull();
		await userEvent.click(screen.getByText("更多选项"));

		expect(onSelectTab).toHaveBeenCalledWith("extensions");
		expect(onSelectChild).not.toHaveBeenCalled();
	});

	it("展开态跟随选中态：选中即展开，切走即收起", () => {
		const { rerender } = renderSidebar({ activeTab: "extensions" });
		expect(screen.getByText("浏览器操作")).toBeTruthy();
		expect(screen.getByText("更多选项").closest("button")?.getAttribute("aria-expanded")).toBe("true");

		rerender({ activeTab: "general" });
		expect(screen.queryByText("浏览器操作")).toBeNull();
	});

	it("展开「更多选项」时把刚展开的清单滚进可见区", async () => {
		const { container, rerender } = renderSidebar();
		const nav = container.querySelector("nav") as HTMLElement;
		Object.defineProperty(nav, "scrollHeight", { configurable: true, value: 640 });
		Object.defineProperty(nav, "scrollTop", { configurable: true, writable: true, value: 0 });
		Object.defineProperty(nav, "scrollTo", {
			configurable: true,
			value: (options: ScrollToOptions) => {
				nav.scrollTop = options.top ?? 0;
			},
		});

		rerender({ activeTab: "extensions" });

		await screen.findByText("浏览器操作");
		// 滚动落到底：清单整段进入可视区，而不是停在折叠前的位置。
		await waitFor(() => expect(nav.scrollTop).toBe(640));
	});

	it("导航底部留出额外内边距，末项不贴着窗口底", () => {
		const { container } = renderSidebar();
		const nav = container.querySelector("nav") as HTMLElement;
		expect(nav.className).toContain("pb-8");
	});

	it("下级入口也带彩色图标底，同一入口每次渲染颜色不变", () => {
		const iconBackground = (container: HTMLElement) =>
			[...container.querySelector('button[title="浏览器操作"] > span')!.classList].find((name) =>
				name.startsWith("bg-settings-icon-"),
			);
		const first = renderSidebar({ activeTab: "extensions" });
		const color = iconBackground(first.container);
		first.rerender({ activeTab: "general" });
		first.rerender({ activeTab: "extensions" });

		expect(color).toBeTruthy();
		expect(iconBackground(first.container)).toBe(color);
	});

	it("下级入口走 onSelectChild，不重复切标签", async () => {
		const { onSelectTab, onSelectChild } = renderSidebar({ activeTab: "extensions" });

		await userEvent.click(screen.getByText("设计"));

		expect(onSelectChild).toHaveBeenCalledWith("workspace:vetta-ui-design/gallery");
		expect(onSelectTab).not.toHaveBeenCalled();
	});

	it("窄侧栏不展开清单，文字读不出来", () => {
		renderSidebar({ activeTab: "extensions", narrow: true });

		expect(screen.queryByText("浏览器操作")).toBeNull();
	});

	it("深链停在某个下级入口时自动展开并高亮它", () => {
		renderSidebar({ activeChildKey: "workspace:vetta-ui-design/gallery" });

		// 从列表页或深链进来时，用户要能立刻看出自己停在哪一层。
		expect(screen.getByText("设计")).toBeTruthy();
		expect(screen.getByText("设计").closest("button")?.getAttribute("aria-current")).toBe("page");
		expect(screen.getByText("浏览器操作").closest("button")?.getAttribute("aria-current")).toBeNull();
	});

	it("没有下级入口的标签只是一行普通入口", async () => {
		const { onSelectTab } = renderSidebar();

		await userEvent.click(screen.getByText("通用设置"));

		expect(onSelectTab).toHaveBeenCalledWith("general");
		expect(screen.getByText("通用设置").closest("button")?.getAttribute("aria-expanded")).toBeNull();
	});
	it("标签超出视口时导航区可滚动、隐藏滚动条，并通过渐变叠层只在有内容的一侧渐隐", async () => {
		const { container } = render(
			<SettingsSidebarView
				activeTab="general"
				betaBadgeLabel="BETA"
				narrow={false}
				onSelectTab={vi.fn()}
				groups={GROUPS}
			/>
		);
		const nav = container.querySelector("nav") as HTMLElement;
		const topFade = container.querySelector<HTMLElement>('[data-fade-edge="top"]');
		const bottomFade = container.querySelector<HTMLElement>('[data-fade-edge="bottom"]');
		expect(nav.className).toContain("no-scrollbar");
		expect(nav.className).toContain("overflow-y-auto");
		expect(topFade).not.toBeNull();
		expect(bottomFade).not.toBeNull();
		// 不在滚动容器上挂 mask-image，避免离屏合成层开销
		expect(nav.style.maskImage).toBeFalsy();
		expect(topFade?.dataset.visible).toBe("false");
		expect(bottomFade?.dataset.visible).toBe("false");

		const metrics = { scrollHeight: 600, clientHeight: 200, scrollTop: 0 };
		for (const [key, value] of Object.entries(metrics)) {
			Object.defineProperty(nav, key, { configurable: true, writable: true, value });
		}
		await scrollAndPaint(nav);
		// 在顶部：只有底部渐隐
		expect(nav.style.maskImage).toBeFalsy();
		expect(topFade?.dataset.visible).toBe("false");
		expect(bottomFade?.dataset.visible).toBe("true");

		(nav as unknown as { scrollTop: number }).scrollTop = 100;
		await scrollAndPaint(nav);
		expect(nav.style.maskImage).toBeFalsy();
		expect(topFade?.dataset.visible).toBe("true");
		expect(bottomFade?.dataset.visible).toBe("true");

		(nav as unknown as { scrollTop: number }).scrollTop = 400;
		await scrollAndPaint(nav);
		// 到底：只有顶部渐隐
		expect(nav.style.maskImage).toBeFalsy();
		expect(topFade?.dataset.visible).toBe("true");
		expect(bottomFade?.dataset.visible).toBe("false");
	});
});
