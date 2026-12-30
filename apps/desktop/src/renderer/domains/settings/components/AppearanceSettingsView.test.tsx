// @vitest-environment jsdom
/**
 * 外观设置页的「新会话页装饰」这块区域：装饰件与纹理收在同一块里，
 * 用户点纹理卡片能把选择交回模型，选中态跟着走。
 */
import { act, fireEvent, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useChatBackground } from "@shared/hooks/useChatBackground";
import { CHAT_BACKGROUND_STORAGE_KEY } from "@shared/theme/chat-background";
import { THEMES } from "@shared/theme/themes";
import { defaultSessionLayoutAtom } from "@shared/store/standalone-activity-atoms";
import { applyInitialUserBubbleAppearance, USER_BUBBLE_PALETTE } from "@shared/theme/user-bubble-appearance";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { AppIconChoice } from "@/shared/app-icon";
import type { AppearanceSettingsModel } from "./useAppearanceSettingsModel";

const { renderMarioPreview } = vi.hoisted(() => ({ renderMarioPreview: vi.fn() }));

vi.mock("@shared/components/mario/PixelMarioBlocks", () => ({
	PixelMarioBlocks: () => {
		renderMarioPreview();
		return <div data-testid="mario-preview" />;
	},
}));

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { exists: () => true } }),
}));

// jsdom 没有 ResizeObserver，界面大小气泡的尖角定位要用。
vi.stubGlobal(
	"ResizeObserver",
	class {
		observe() {}
		unobserve() {}
		disconnect() {}
	},
);

const { AppearanceSettingsView } = await import("./AppearanceSettingsView.js");

function model(
	overrides: Partial<Omit<AppearanceSettingsModel, "actions">> & {
		actions?: Partial<AppearanceSettingsModel["actions"]>;
	} = {},
): AppearanceSettingsModel {
	return {
		actions: Object.assign(
			{
				changeLanguage: vi.fn(),
				changeMode: vi.fn(),
				changeThemeName: vi.fn(),
				setAppIcon: vi.fn(),
				setChatBackground: vi.fn(),
				selectUiTheme: vi.fn(),
				setOrnament: vi.fn(),
				setTexture: vi.fn(),
				setGithubStarVisible: vi.fn(),
				setUiZoom: vi.fn(),
				resetUiZoom: vi.fn(),
				restoreThemePairing: vi.fn(),
			},
			overrides.actions,
		),
		activeUiThemeId: "default",
		appIconOptions: [
			{ active: true, id: "default", label: "默认", preview: "default.png" },
			{ active: false, id: "router", label: "柯基", preview: "router.png" },
			{ active: false, id: "coding", label: "编程", preview: "coding.png" },
		],
		chatBackgroundId: "none",
		githubStarVisible: true,
		chatBackgroundOptions: [
			{ hint: "chatBackgroundNoneHint", id: "none", label: "无" },
			{ hint: "chatBackgroundDoodleHint", id: "doodle", label: "涂鸦" },
		],
		labels: {
			appIcon: { close: "关闭", description: "拖动浏览" },
			colorThemes: { close: "关闭主题", description: "点一下即可换上", viewMore: "查看更多" },
			themePairing: { intact: "已跟随主题", changed: "已单独改过", restore: "恢复默认搭配" },
			githubStarPrompt: "显示 GitHub Star 引导",
			githubStarPromptHint: "githubStarPromptHint",
			newSessionDecorHint: "newSessionDecorHint",
			newSessionDecorTitle: "新会话页装饰",
			ornamentHint: "ornamentHint",
			sections: {
				appIcon: "应用图标",
				language: "语言",
				mode: "外观模式",
				ornament: "装饰件",
				texture: "纹理",
				theme: "主题颜色",
				uiTheme: "界面主题",
				uiZoom: "界面大小",
			},
			textureHint: "textureHint",
			title: "外观",
			uiZoomReset: "恢复默认",
			uiZoomSliderLabel: "界面大小滑块",
		},
		language: "system",
		languages: [],
		mode: "dark",
		modeOptions: [],
		ornamentId: "none",
		ornamentOptions: [{ active: true, hint: "ornamentNoneHint", id: "none", label: "无" }],
		showUiTheme: false,
		textureId: "grid",
		textureOptions: [
			{ active: false, hint: "textureNoneHint", id: "none", label: "无" },
			{ active: true, hint: "textureGridHint", id: "grid", label: "网格" },
		],
		themeName: "default",
		themePairing: null,
		themes: [],
		uiThemes: [],
		uiZoom: { default: 1, factor: 1, stepIndex: 2, steps: [0.75, 0.9, 1, 1.1, 1.25, 1.5] },
		...overrides,
	};
}

function AppearanceWithChatBackground() {
	const { background, setBackground } = useChatBackground();
	return <AppearanceSettingsView model={model({ chatBackgroundId: background.id, actions: { setChatBackground: setBackground } })} />;
}

function AppearanceWithAppIcon() {
	const [iconId, setIconId] = useState<AppIconChoice>("default");
	const base = model();
	return (
		<AppearanceSettingsView
			model={{
				...base,
				actions: { ...base.actions, setAppIcon: setIconId },
				appIconOptions: base.appIconOptions.map((option) => ({ ...option, active: option.id === iconId })),
			}}
		/>
	);
}

function AppearanceWithTheme({ themes = THEMES }: { themes?: AppearanceSettingsModel["themes"] }) {
	const [themeName, setThemeName] = useState(themes[0]?.id ?? "default");
	return <AppearanceSettingsView model={model({ themeName, themes, actions: { changeThemeName: setThemeName } })} />;
}

/** 名字取「配色 1」起，按顺序排。 */
function manyThemes(count: number): AppearanceSettingsModel["themes"] {
	const [base] = THEMES;
	if (!base) throw new Error("no built-in theme");
	return Array.from({ length: count }, (_, index) => ({ ...base, id: `t${index + 1}`, label: `配色 ${index + 1}` }));
}

describe("AppearanceSettingsView 的主题颜色区域", () => {
	it("点另一款主题颜色后，选中态移到那一款，原来那款取消选中", async () => {
		const [current, next] = THEMES;
		const view = render(<AppearanceWithTheme />);
		expect(view.getByRole("button", { name: current?.label, pressed: true })).toBeTruthy();

		await userEvent.click(view.getByRole("button", { name: next?.label, pressed: false }));

		expect(view.getByRole("button", { name: next?.label, pressed: true })).toBeTruthy();
		expect(view.getByRole("button", { name: current?.label, pressed: false })).toBeTruthy();
	});

	const themeNames = (root: HTMLElement) =>
		within(root)
			.getAllByRole("button", { name: /^配色/ })
			.map((button) => button.textContent);

	it("在主题舞台里点卡片之间的空白会关闭舞台", async () => {
		const user = userEvent.setup();
		const view = render(<AppearanceWithTheme themes={manyThemes(10)} />);
		await user.click(view.getByRole("button", { name: "查看更多" }));

		await user.click(within(view.getByRole("dialog")).getByRole("button", { name: "配色 10" }).parentElement as HTMLElement);
		expect(view.queryByRole("dialog")).toBeNull();
	});

	it("九款以内全部平铺，没有「查看更多」", () => {
		const view = render(<AppearanceWithTheme themes={manyThemes(9)} />);

		expect(themeNames(view.container)).toHaveLength(9);
		expect(view.queryByRole("button", { name: "查看更多" })).toBeNull();
	});

	it("满十款时第九格变成「查看更多」，在舞台里选中的主题回到设置页仍看得见", async () => {
		const user = userEvent.setup();
		const view = render(<AppearanceWithTheme themes={manyThemes(10)} />);
		expect(themeNames(view.container)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `配色 ${n}`));

		await user.click(view.getByRole("button", { name: "查看更多" }));
		const stage = view.getByRole("dialog");
		expect(themeNames(stage)).toHaveLength(10);

		await user.click(within(stage).getByRole("button", { name: "配色 10" }));
		// 选完不关，可以接着换。
		expect(within(stage).getByRole("button", { name: "配色 10", pressed: true })).toBeTruthy();

		await user.click(within(stage).getByRole("button", { name: "关闭主题" }));
		expect(view.queryByRole("dialog")).toBeNull();
		expect(themeNames(view.container)).toEqual([1, 2, 3, 4, 5, 6, 7, 10].map((n) => `配色 ${n}`));
		expect(view.getByRole("button", { name: "配色 10", pressed: true })).toBeTruthy();
	});
});

describe("AppearanceSettingsView 的聊天外观区域", () => {
	it("预览聊天背景，独立切换气泡形状、颜色和字重并恢复气泡偏好", async () => {
		const root = document.documentElement;
		const user = userEvent.setup();
		const openSettings = () => render(<Provider store={createStore()}><AppearanceWithChatBackground /></Provider>);
		applyInitialUserBubbleAppearance();
		try {
			const settings = openSettings();
			const shape = settings.getByRole("button", { name: "userBubbleShape" });
			const colorGroup = () => settings.getByRole("radiogroup", { name: "userBubbleColor" });
			const preview = settings.getByText("userBubblePreview");
			expect(preview.closest('[data-message-visual="outgoingbubble"]')).not.toBeNull();
			const section = preview.closest('[data-setting-section-id="appearance-chat-background"]');
			expect(settings.getByRole("heading", { name: "section_appearance-chat-background" })).toBeTruthy();
			// 没选过时默认铺涂鸦，预览里就有那层纹路。
			expect(section?.querySelector("svg pattern")).not.toBeNull();
			await user.click(settings.getByRole("button", { name: "chatAppearanceBackground" }));
			await user.click(settings.getByRole("button", { name: "无" }));
			await user.keyboard("{Escape}");
			expect(section?.querySelector("svg pattern")).toBeNull();
			expect(localStorage.getItem(CHAT_BACKGROUND_STORAGE_KEY)).toBe("none");
			expect(root.dataset.userBubbleShape).toBe("default");
			expect(root.style.getPropertyValue("--user-bubble-bg")).toBe("");

			await user.click(shape);
			await user.click(settings.getByRole("menuitemradio", { name: "userBubbleShapes.chat" }));
			expect(root.dataset.userBubbleShape).toBe("chat");
			// 气泡颜色是一排色点：默认（跟随主题）在最前，选中的那枚标出 aria-checked。
			expect(colorGroup()).toBeTruthy();
			expect(settings.getByRole("radio", { name: "userBubbleColors.default" }).getAttribute("aria-checked")).toBe("true");

			await user.click(settings.getByRole("radio", { name: "userBubbleColors.yellow" }));
			expect(root.dataset.userBubbleShape).toBe("chat");
			expect(root.style.getPropertyValue("--user-bubble-bg")).toBe(USER_BUBBLE_PALETTE.yellow.background);
			expect(root.style.getPropertyValue("--user-bubble-fg")).toBe(USER_BUBBLE_PALETTE.yellow.foreground);
			await user.click(settings.getByRole("button", { name: "userBubbleWeight" }));
			await user.click(settings.getByRole("menuitemradio", { name: "userBubbleWeights.semibold" }));
			expect(root.dataset.userBubbleWeight).toBe("semibold");
			settings.unmount();

			delete root.dataset.userBubbleShape;
			delete root.dataset.userBubbleWeight;
			root.style.removeProperty("--user-bubble-bg");
			applyInitialUserBubbleAppearance();
			const reopened = openSettings();
			expect(reopened.getByRole("button", { name: "userBubbleWeight" }).textContent).toContain("userBubbleWeights.semibold");
			expect(root.dataset.userBubbleWeight).toBe("semibold");
			expect(reopened.getByRole("button", { name: "userBubbleShape" }).textContent).toContain("userBubbleShapes.chat");
			expect(reopened.getByRole("radio", { name: "userBubbleColors.yellow" }).getAttribute("aria-checked")).toBe("true");
			expect(root.dataset.userBubbleShape).toBe("chat");
			expect(root.style.getPropertyValue("--user-bubble-bg")).toBe(USER_BUBBLE_PALETTE.yellow.background);

			await user.click(reopened.getByRole("button", { name: "userBubbleShape" }));
			await user.click(reopened.getByRole("menuitemradio", { name: "userBubbleShapes.default" }));
			expect(root.dataset.userBubbleShape).toBe("default");
			expect(root.dataset.userBubbleColor).toBe("yellow");
			await user.click(reopened.getByRole("radio", { name: "userBubbleColors.default" }));
			expect(root.dataset.userBubbleColor).toBe("default");
			expect(root.style.getPropertyValue("--user-bubble-bg")).toBe("");
			expect(root.style.getPropertyValue("--user-bubble-fg")).toBe("");
			expect(root.dataset.userBubbleWeight).toBe("semibold");
		} finally {
			localStorage.removeItem(CHAT_BACKGROUND_STORAGE_KEY);
			localStorage.removeItem("vetta-user-bubble-appearance");
			applyInitialUserBubbleAppearance();
		}
	});

	it("气泡颜色可以自定义：挑完颜色后气泡变量、选中态与持久化都跟着走", async () => {
		const root = document.documentElement;
		const user = userEvent.setup();
		applyInitialUserBubbleAppearance();
		try {
			const settings = render(<Provider store={createStore()}><AppearanceWithChatBackground /></Provider>);

			await user.click(settings.getByRole("radio", { name: "userBubbleColorCustom" }));
			const input = await settings.findByRole("textbox", { name: "userBubbleColorValueInput" });
			await user.clear(input);
			await user.type(input, "#8ec5ff{Enter}");

			// 亮底黑字：自选色要自己决定前景，否则浅色气泡上的白字看不清。
			expect(root.dataset.userBubbleColor).toBe("#8ec5ff");
			expect(root.style.getPropertyValue("--user-bubble-bg")).toBe("#8ec5ff");
			expect(root.style.getPropertyValue("--user-bubble-fg")).toBe("#1d1d1f");
			const saved = JSON.parse(localStorage.getItem("vetta-user-bubble-appearance") ?? "null") as { color?: string } | null;
			expect(saved?.color).toBe("#8ec5ff");
			settings.unmount();

			delete root.dataset.userBubbleColor;
			root.style.removeProperty("--user-bubble-bg");
			root.style.removeProperty("--user-bubble-fg");
			applyInitialUserBubbleAppearance();
			const reopened = render(<Provider store={createStore()}><AppearanceWithChatBackground /></Provider>);
			expect(reopened.getByRole("radio", { name: "userBubbleColorCustom" }).getAttribute("aria-checked")).toBe("true");
			expect(reopened.getByRole("radio", { name: "userBubbleColors.yellow" }).getAttribute("aria-checked")).toBe("false");
			expect(root.style.getPropertyValue("--user-bubble-bg")).toBe("#8ec5ff");
		} finally {
			localStorage.removeItem("vetta-user-bubble-appearance");
			applyInitialUserBubbleAppearance();
		}
	});
});

describe("AppearanceSettingsView 的新会话页装饰区域", () => {
	it("在纹理舞台里点卡片之间的空白会关闭舞台", async () => {
		const view = render(<AppearanceSettingsView model={model()} />);
		await userEvent.click(view.getByRole("button", { name: "纹理" }));

		await userEvent.click((await view.findByTitle("textureNoneHint")).parentElement as HTMLElement);
		expect(view.queryByRole("dialog")).toBeNull();
	});

	it("装饰件与纹理是「新会话页装饰」这一组里的两个设置项，选项收在舞台里", () => {
		const view = render(<AppearanceSettingsView model={model()} />);

		const headings = Array.from(view.container.querySelectorAll("h2")).map((h) => h.textContent?.trim());
		expect(headings).toContain("新会话页装饰");
		expect(view.getByRole("button", { name: "newSessionDecorHint" })).toBeTruthy();
		// 触发器只显示当前选中的那一档，别的档在舞台打开前不渲染。
		expect(view.getByRole("button", { name: "纹理" }).textContent).toContain("网格");
		expect(view.queryByTitle("textureNoneHint")).toBeNull();
	});

	it("点开纹理舞台选「无」，把纹理选择交回模型，舞台留着可以接着比", async () => {
		const setTexture = vi.fn();
		const view = render(<AppearanceSettingsView model={model({ actions: { setTexture } })} />);

		await userEvent.click(view.getByRole("button", { name: "纹理" }));
		await userEvent.click(await view.findByTitle("textureNoneHint"));

		expect(setTexture).toHaveBeenCalledWith("none");
		await userEvent.click(within(view.getByRole("dialog", { name: "纹理" })).getByRole("button", { name: "关闭主题" }));
		expect(view.queryByRole("dialog")).toBeNull();
	});

	it("舞台里当前铺着的那档带选中态，另一档没有", async () => {
		const view = render(<AppearanceSettingsView model={model()} />);

		await userEvent.click(view.getByRole("button", { name: "纹理" }));
		const grid = await view.findByTitle("textureGridHint");
		const none = await view.findByTitle("textureNoneHint");

		expect(grid.getAttribute("aria-pressed")).toBe("true");
		expect(none.getAttribute("aria-pressed")).toBe("false");
	});

	it("切换外观模式时不会重新渲染无关的装饰预览", async () => {
		const initial = model({
			ornamentId: "mario",
			ornamentOptions: [{ active: true, hint: "marioHint", id: "mario", label: "马里奥" }],
		});
		renderMarioPreview.mockClear();
		const view = render(<AppearanceSettingsView model={initial} />);
		await userEvent.click(view.getByRole("button", { name: "装饰件" }));
		await view.findByTitle("marioHint");
		const rendered = renderMarioPreview.mock.calls.length;

		view.rerender(<AppearanceSettingsView model={{ ...initial, mode: "light" }} />);

		expect(renderMarioPreview).toHaveBeenCalledTimes(rendered);
	});

	it("应用图标：点一枚立即换上，浮层留着可以接着换，Esc 关闭后设置行显示新图标", async () => {
		const user = userEvent.setup();
		const view = render(<AppearanceWithAppIcon />);

		await user.click(view.getByRole("button", { name: "默认" }));
		const dialog = within(await view.findByRole("dialog", { name: "应用图标" }));
		expect(dialog.getByRole("button", { name: "默认", pressed: true })).toBeTruthy();

		await user.click(dialog.getByRole("button", { name: "柯基" }));
		expect(dialog.getByRole("button", { name: "柯基", pressed: true })).toBeTruthy();
		await user.click(dialog.getByRole("button", { name: "编程" }));
		expect(dialog.getByRole("button", { name: "编程", pressed: true })).toBeTruthy();
		expect(dialog.getByRole("button", { name: "柯基", pressed: false })).toBeTruthy();

		await user.keyboard("{Escape}");
		expect(view.queryByRole("dialog")).toBeNull();
		expect(view.getByRole("button", { name: "编程" })).toBeTruthy();

		await user.click(view.getByRole("button", { name: "编程" }));
		await user.click(await view.findByRole("button", { name: "关闭" }));
		expect(view.queryByRole("dialog")).toBeNull();
	});

	it("应用图标：从图标上开始拖动只移动表盘，松手不会换图标", async () => {
		const user = userEvent.setup();
		const view = render(<AppearanceWithAppIcon />);
		await user.click(view.getByRole("button", { name: "默认" }));
		const icon = await view.findByRole("button", { name: "柯基" });
		// jsdom 的指针事件不带坐标与主指针标记，补上才会被识别为拖动。
		const pointer = (target: Element | Window, type: string, pageX: number) =>
			act(async () => {
				const event = new MouseEvent(type, { bubbles: true, button: 0, buttons: 1 });
				Object.defineProperties(event, {
					pageX: { value: pageX },
					pageY: { value: 0 },
					isPrimary: { value: true },
					pointerId: { value: 1 },
					pointerType: { value: "mouse" },
				});
				target.dispatchEvent(event);
				await new Promise((resolve) => setTimeout(resolve, 40));
			});

		await pointer(icon, "pointerdown", 0);
		for (const pageX of [20, 60, 100]) await pointer(window, "pointermove", pageX);
		await pointer(window, "pointerup", 100);
		fireEvent.click(icon);
		expect(view.getByRole("button", { name: "默认", pressed: true })).toBeTruthy();

		await user.click(icon);
		expect(view.getByRole("button", { name: "柯基", pressed: true })).toBeTruthy();
	});

	it("界面大小行只显示当前百分比，点开气泡后恢复默认在默认值时不可点", async () => {
		const view = render(<AppearanceSettingsView model={model()} />);

		expect(view.queryByRole("button", { name: "恢复默认" })).toBeNull();
		await userEvent.click(view.getByText("100%"));

		expect(((await view.findByRole("button", { name: "恢复默认" })) as HTMLButtonElement).disabled).toBe(true);
	});

	it("偏离默认值时可在气泡里恢复默认", async () => {
		const resetUiZoom = vi.fn();
		const view = render(
			<AppearanceSettingsView
				model={model({
					uiZoom: { default: 1, factor: 1.25, stepIndex: 4, steps: [0.75, 0.9, 1, 1.1, 1.25, 1.5] },
					actions: { resetUiZoom },
				})}
			/>,
		);

		await userEvent.click(view.getByText("125%"));
		await userEvent.click(await view.findByRole("button", { name: "恢复默认" }));

		expect(resetUiZoom).toHaveBeenCalledTimes(1);
	});

	it("在气泡里点某一档的文字，按该档的比例设置界面大小", async () => {
		const setUiZoom = vi.fn();
		const view = render(<AppearanceSettingsView model={model({ actions: { setUiZoom } })} />);

		await userEvent.click(view.getByText("100%"));
		await userEvent.click(await view.findByRole("button", { name: "125%" }));

		expect(setUiZoom).toHaveBeenCalledWith(1.25);
	});

	it("关掉「显示 GitHub Star 引导」把选择交回模型", async () => {
		const setGithubStarVisible = vi.fn();
		const view = render(<AppearanceSettingsView model={model({ actions: { setGithubStarVisible } })} />);
		// 设置行：标题 span → 左侧标题块 → 整行。
		const row = view.getByText("显示 GitHub Star 引导").parentElement?.parentElement as HTMLElement;

		await userEvent.click(within(row).getByRole("switch"));

		expect(setGithubStarVisible).toHaveBeenCalledWith(false);
	});
});

describe("默认会话布局", () => {
	it("选独立模式后成为默认", async () => {
		const store = createStore();
		const view = render(
			<Provider store={store}>
				<AppearanceSettingsView model={model()} />
			</Provider>,
		);
		await userEvent.click(view.getByRole("button", { name: "section_appearance-session-layout" }));
		await userEvent.click(await within(document.body).findByRole("menuitemradio", { name: "sessionLayouts.standalone" }));
		expect(store.get(defaultSessionLayoutAtom)).toBe("standalone");
	});
});
