// @vitest-environment jsdom
import { useWindowControlsModel } from "@shared/app-shell/window-controls/useWindowControlsModel";
import { TooltipProvider } from "@shared/components/ui/tooltip";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ThemeHost, ThemeHostProvider } from "@vetta-org/theme-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
	vi.stubGlobal("vetta", {
		config: { get: async () => ({}), set: async () => undefined },
		i18n: { onLanguageChanged: () => () => undefined },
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
