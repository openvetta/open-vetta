// @vitest-environment jsdom
import { useWindowControlsModel } from "@shared/app-shell/window-controls/useWindowControlsModel";
import { VETTA_GITHUB_URL } from "@shared/github";
import { TooltipProvider } from "@shared/components/ui/tooltip";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { sidebarSessionViewAtom } from "@shared/store/atoms";
import { getDefaultStore } from "jotai";
import { type ThemeHost, ThemeHostProvider } from "@vetta-org/theme-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isSetupWizardCompleted } from "../storage";
import { SetupWizard } from "./SetupWizard";

const platform = vi.hoisted(() => ({ isMac: false }));

vi.mock("@shared/lib/platform", async (importOriginal) => ({
	...(await importOriginal<object>()),
	get isMac() {
		return platform.isMac;
	},
}));
vi.mock("react-i18next", async (importOriginal) => ({
	...(await importOriginal<object>()),
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "zh" } }),
}));

/** 主进程侧窗口的最小替身。 */
let windowState: "open" | "minimized" | "closed" = "open";
let openedUrl: string | null = null;

function openWizard(): void {
	const host = { appShell: { useWindowControlsModel } } as unknown as ThemeHost;
	render(
		<ThemeHostProvider host={host}>
			<TooltipProvider>
				<SetupWizard />
			</TooltipProvider>
		</ThemeHostProvider>,
	);
}

beforeEach(() => {
	localStorage.clear();
	windowState = "open";
	openedUrl = null;
	vi.stubGlobal("vetta", {
		config: { get: async () => ({}), set: async () => undefined },
		i18n: { onLanguageChanged: () => () => undefined },
		shell: {
			openExternal: async (url: string) => {
				openedUrl = url;
			},
		},
		window: {
			close: async () => {
				windowState = "closed";
			},
			minimize: async () => {
				windowState = "minimized";
			},
			isMaximized: async () => false,
			onMaximizedChanged: () => () => undefined,
		},
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("从头走完引导", () => {
	it("步骤条可以直接跳步，最后一步能去 GitHub 点 Star，完成后恢复背后的界面", async () => {
		platform.isMac = false;
		openWizard();
		const root = document.documentElement;
		// 打开期间背后的界面停画（styles.css 按这个标记隐藏）。
		expect(root.hasAttribute("data-setup-wizard-open")).toBe(true);
		expect(screen.getByRole("heading", { name: "setupWizard.languageAppearance.title" })).toBeDefined();

		await userEvent.click(screen.getByRole("button", { name: "setupWizard.next" }));
		const stepper = screen.getByRole("navigation", { name: "setupWizard.progress" });
		const executionMode = within(stepper).getByRole("button", { name: "setupWizard.executionMode.title" });
		expect(executionMode.getAttribute("aria-current")).toBe("step");
		await userEvent.click(screen.getByRole("button", { name: "setupWizard.back" }));
		expect(screen.getByRole("heading", { name: "setupWizard.languageAppearance.title" })).toBeDefined();

		await userEvent.click(within(stepper).getByRole("button", { name: "setupWizard.welcome.title" }));
		await userEvent.click(screen.getByRole("button", { name: "setupWizard.star.action" }));
		expect(openedUrl).toBe(VETTA_GITHUB_URL);
		expect(screen.getByText("setupWizard.star.opened")).toBeDefined();

		await userEvent.click(screen.getByRole("button", { name: "setupWizard.getStarted" }));
		expect(screen.queryByRole("navigation")).toBeNull();
		expect(root.hasAttribute("data-setup-wizard-open")).toBe(false);
		expect(isSetupWizardCompleted()).toBe(true);
	});
});

describe("选会话怎么分组", () => {
	it("默认按项目，点选按状态后侧边栏立即改用状态分组，重启后仍记得", async () => {
		openWizard();
		const stepper = screen.getByRole("navigation", { name: "setupWizard.progress" });
		await userEvent.click(within(stepper).getByRole("button", { name: "setupWizard.sessionGrouping.title" }));
		const options = screen.getByRole("radiogroup", { name: "setupWizard.sessionGrouping.title" });
		expect(within(options).getByRole("radio", { checked: true }).textContent).toContain(
			"setupWizard.sessionGrouping.projectDesc",
		);

		await userEvent.click(within(options).getByRole("radio", { name: /setupWizard\.sessionGrouping\.statusDesc/ }));
		expect(within(options).getByRole("radio", { checked: true }).textContent).toContain(
			"setupWizard.sessionGrouping.statusDesc",
		);
		expect(getDefaultStore().get(sidebarSessionViewAtom).grouping).toBe("status");
		expect(Object.values({ ...localStorage }).some((value) => String(value).includes('"grouping":"status"'))).toBe(true);
	});
});

describe("引导页的窗口按钮", () => {
	it("Windows / Linux 上没走完引导也能最小化和关闭应用", async () => {
		platform.isMac = false;
		openWizard();
		await userEvent.click(screen.getByRole("button", { name: "appShell.windowControls.minimize" }));
		expect(windowState).toBe("minimized");
		await userEvent.click(screen.getByRole("button", { name: "appShell.windowControls.close" }));
		expect(windowState).toBe("closed");
	});

	it("macOS 用系统红绿灯，不重复画", () => {
		platform.isMac = true;
		openWizard();
		expect(screen.getByRole("button", { name: "setupWizard.skip" })).toBeDefined();
		expect(screen.queryByRole("button", { name: "appShell.windowControls.close" })).toBeNull();
	});
});
