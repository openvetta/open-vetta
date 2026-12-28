// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { Provider } from "jotai";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import project from "@/shared/i18n/locales/en/project.json";
import settings from "@/shared/i18n/locales/en/settings.json";
import { SidebarBottomBar } from "./SidebarBottomBar";

const i18n = createInstance();
await i18n.init({ lng: "en", fallbackLng: "en", resources: { en: { project, settings } } });

vi.mock("@tanstack/react-router", () => ({
	useLocation: (options?: { select?: (location: { pathname: string }) => unknown }) =>
		options?.select ? options.select({ pathname: "/" }) : { pathname: "/" },
	useNavigate: () => () => {},
}));

beforeEach(() => {
	const subscribe = () => () => {};
	vi.stubGlobal("vetta", {
		config: { get: async () => ({ projects: [] }), onShortcutsChanged: subscribe },
		im: { subscribeStatus: async () => () => {}, getStatus: async () => ({ transport: "offline" }) },
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("从左到右依次是设置、工作空间切换、视图设置，Tab 顺序与视觉一致", () => {
	render(
		<Provider>
			<I18nextProvider i18n={i18n}>
				<SidebarBottomBar />
			</I18nextProvider>
		</Provider>,
	);
	expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
		"Settings",
		"Main workspace",
		"New workspace",
		"View options",
	]);
});
