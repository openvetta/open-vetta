// @vitest-environment jsdom

import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPEN_MODEL_SELECTOR_EVENT } from "@/shared/shortcuts";
import { ModelSelector } from "./ModelSelector";
import { ModelSelectorFooterProvider, type ModelSelectorFooterValue } from "./model-selector-footer";

const catalog = vi.hoisted(() => ({ revalidate: vi.fn(async () => undefined) }));
const selected = { key: "p/a", provider: "p", modelId: "a", displayName: "Alpha" };

vi.mock("@shared/store/model-catalog", () => ({ modelCatalog: catalog }));
vi.mock("../hooks/useModelSelectorModel", () => ({
	useModelSelectorModel: () => ({
		empty: false,
		viewProps: {
			selectedModel: selected.key,
			selectedOption: selected,
			menuLevels: [],
			groups: [{ provider: "p", label: "Provider", models: [selected] }],
			labels: {
				placeholder: "Select model",
				searchPlaceholder: "Search models",
				clearSearch: "Clear",
				noResults: "None",
				noResultsHint: "Hint",
				reasoningHeader: "Reasoning",
				modelHeader: "Models",
				cloudOnly: "Cloud",
				visionBadge: "Vision",
				defaultBadge: "Default",
				levelLabel: (value: string) => value,
			},
			onModelSelect: vi.fn(),
			onReasoningSelect: vi.fn(),
			onOpenChange: (open: boolean) => {
				if (open) void catalog.revalidate();
			},
		},
	}),
}));
vi.mock("@shared/hooks/useShortcutBinding", () => ({ useShortcutBinding: () => "mod+p" }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

const executionMode: NonNullable<ModelSelectorFooterValue["executionMode"]> = {
	open: false,
	disabled: false,
	selectedOption: {
		mode: "sandbox",
		icon: "icon-[solar--shield-linear]",
		label: "Sandbox",
		title: "Sandbox mode",
		disabled: false,
		selected: true,
	},
	options: [],
	onOpenChange: vi.fn(),
	onSelect: vi.fn(),
};

/** 挂在真实的内存路由里：设置按钮跳转后，断言路由最终停在哪一页。 */
async function renderWithFooter(value: ModelSelectorFooterValue | null) {
	const rootRoute = createRootRoute({
		component: () => (
			<ModelSelectorFooterProvider value={value}>
				<ModelSelector />
				<Outlet />
			</ModelSelectorFooterProvider>
		),
	});
	const routeTree = rootRoute.addChildren([
		createRoute({ getParentRoute: () => rootRoute, path: "/" }),
		createRoute({ getParentRoute: () => rootRoute, path: "/settings/$tab" }),
	]);
	const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/"] }) });
	await act(() => router.load());
	render(<RouterProvider router={router} />);
	return router;
}

const fireShortcut = () => act(() => void window.dispatchEvent(new Event(OPEN_MODEL_SELECTOR_EVENT)));

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		},
	);
	HTMLElement.prototype.scrollIntoView = vi.fn();
	vi.stubGlobal("scrollTo", vi.fn());
	catalog.revalidate.mockClear();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("ModelSelector 底栏与快捷键", () => {
	it("快捷键事件切换菜单开合，并像手动打开一样刷新模型目录", async () => {
		await renderWithFooter({ active: true });
		expect(screen.queryByPlaceholderText("Search models")).toBeNull();

		fireShortcut();
		expect(await screen.findByPlaceholderText("Search models")).toBeTruthy();
		expect(catalog.revalidate).toHaveBeenCalledTimes(1);

		fireShortcut();
		await waitFor(() => expect(screen.queryByPlaceholderText("Search models")).toBeNull());
	});

	it("底栏左侧显示当前快捷键，右侧是沙箱权限选择并带着文字", async () => {
		await renderWithFooter({ active: true, executionMode });
		fireShortcut();
		await screen.findByPlaceholderText("Search models");

		expect(screen.getByText("P")).toBeTruthy();
		expect(screen.getByRole("button", { name: /Sandbox/ }).textContent).toContain("Sandbox");
	});

	it("在模型菜单里打开沙箱菜单：可设为默认且菜单不收起，选中模式后只收起沙箱菜单", async () => {
		function Harness() {
			const [open, setOpen] = useState(false);
			const [mode, setMode] = useState("sandbox");
			const [defaultMode, setDefaultMode] = useState("full-access");
			const sandbox = executionMode.selectedOption;
			const full = { ...sandbox, mode: "full-access", label: "Full access" };
			return (
				<ModelSelectorFooterProvider
					value={{
						active: true,
						executionMode: {
							...executionMode,
							open,
							onOpenChange: setOpen,
							onSelect: setMode,
							selectedOption: mode === "sandbox" ? sandbox : full,
							options: [sandbox, full],
							defaultMode: {
								mode: defaultMode,
								badge: "Default",
								actionLabel: "Make default",
								actionTitle: "",
								disabled: false,
								onSetDefault: () => setDefaultMode(mode),
							},
						},
					}}
				>
					<ModelSelector />
				</ModelSelectorFooterProvider>
			);
		}
		const rootRoute = createRootRoute({ component: Harness });
		const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ["/"] }) });
		await act(() => router.load());
		render(<RouterProvider router={router} />);
		fireShortcut();
		await screen.findByPlaceholderText("Search models");

		const user = userEvent.setup();
		await user.click(screen.getByRole("button", { name: /Sandbox/ }));
		expect((await screen.findByRole("menuitemradio", { name: /Sandbox/ })).getAttribute("aria-checked")).toBe("true");
		expect(screen.getByRole("menuitemradio", { name: /Full access/ }).textContent).toContain("Default");

		// 指针经过外层菜单的模型条目，沙箱菜单不应被关掉
		await user.hover(screen.getByRole("menuitem", { name: /Alpha/ }));
		await user.click(screen.getByRole("menuitem", { name: "Make default" }));
		expect(screen.getByRole("menuitemradio", { name: /Sandbox/ }).textContent).toContain("Default");
		expect(screen.getByRole("menuitemradio", { name: /Full access/ }).textContent).not.toContain("Default");

		await user.click(screen.getByRole("menuitemradio", { name: /Full access/ }));
		expect(await screen.findByRole("button", { name: /Full access/ })).toBeTruthy();
		await waitFor(() => expect(screen.queryByRole("menuitemradio", { name: /Full access/ })).toBeNull());
		expect(screen.getByPlaceholderText("Search models")).toBeTruthy();
	});

	it("底栏最右侧的设置按钮收起菜单并进入设置页的模型", async () => {
		const router = await renderWithFooter({ active: true, executionMode });
		fireShortcut();
		await screen.findByPlaceholderText("Search models");

		const footerButtons = screen.getByRole("button", { name: /Sandbox/ }).parentElement?.parentElement;
		const settings = screen.getByRole("button", { name: "modelSelect.openSettings" });
		expect(footerButtons?.lastElementChild).toBe(settings);

		fireEvent.click(settings);
		await waitFor(() => expect(router.state.location.pathname).toBe("/settings/models"));
		await waitFor(() => expect(screen.queryByPlaceholderText("Search models")).toBeNull());
	});

	it("输入栏不可见（active=false）时不响应快捷键", async () => {
		await renderWithFooter({ active: false, executionMode });
		fireShortcut();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(screen.queryByPlaceholderText("Search models")).toBeNull();
	});

	it("没有底栏上下文的模型选择器不响应快捷键、也没有底栏", async () => {
		await renderWithFooter(null);
		fireShortcut();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(screen.queryByPlaceholderText("Search models")).toBeNull();
	});
});
