// @vitest-environment jsdom
import settings from "@/shared/i18n/locales/zh/settings.json";
import { LAUNCH_TIPS_REPLAY_EVENT, type LaunchTipsDefinition } from "@domains/launch-tips";
import { SETUP_WIZARD_OPEN_EVENT } from "@shared/setup-wizard/storage";
import { updaterStateAtom } from "@shared/store/updater-atoms";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { createStore, Provider } from "jotai";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AboutSettings } from "./AboutSettings";

const launchTips = vi.hoisted(() => ({ definitions: [] as LaunchTipsDefinition[] }));
vi.mock("@domains/launch-tips/definitions", () => ({ LAUNCH_TIPS: launchTips.definitions }));

afterEach(() => {
	launchTips.definitions.length = 0;
	cleanup();
	vi.unstubAllGlobals();
});

async function renderAbout(version = "0.6.49") {
	const i18n = createInstance();
	await i18n.init({ lng: "zh", resources: { zh: { settings } } });
	const store = createStore();
	store.set(updaterStateAtom, { currentVersion: version, phase: "idle" });
	const openExternal = vi.fn();
	vi.stubGlobal("vetta", {
		appIcon: { get: async () => "default", onChanged: () => () => {} },
		shell: { openExternal },
	});
	render(
		<Provider store={store}>
			<I18nextProvider i18n={i18n}>
				<AboutSettings />
			</I18nextProvider>
		</Provider>,
	);
	return { openExternal };
}

describe("AboutSettings", () => {
	it("图标下方显示当前版本，版本分区里能看版本介绍和检查更新", async () => {
		await renderAbout();
		expect(screen.getByText("版本 0.6.49")).toBeTruthy();
		expect(screen.getByRole("button", { name: settings.updaterViewCurrent })).toBeTruthy();
		expect(screen.getByTestId("updater-check")).toBeTruthy();
	});

	it("没有启动提示时不显示重播入口", async () => {
		await renderAbout();
		expect(screen.queryByTestId("launch-tips-replay")).toBeNull();
	});

	it("当前版本有启动提示时可以在关于页重播", async () => {
		launchTips.definitions.push({
			version: "0.6.63",
			level: "normal",
			slides: [{ id: "a", component: () => null }],
		});
		let replayRequests = 0;
		const listener = () => {
			replayRequests += 1;
		};
		window.addEventListener(LAUNCH_TIPS_REPLAY_EVENT, listener);
		await renderAbout("0.6.63");
		fireEvent.click(screen.getByRole("button", { name: settings.aboutLaunchTipsReplay }));
		window.removeEventListener(LAUNCH_TIPS_REPLAY_EVENT, listener);
		expect(replayRequests).toBe(1);
	});

	it("可以在关于页重新打开 App 引导", async () => {
		let opened = 0;
		const listener = () => {
			opened += 1;
		};
		window.addEventListener(SETUP_WIZARD_OPEN_EVENT, listener);
		await renderAbout();
		fireEvent.click(screen.getByRole("button", { name: settings.startAppGuideAction }));
		window.removeEventListener(SETUP_WIZARD_OPEN_EVENT, listener);
		expect(opened).toBe(1);
	});

	it("链接按官网、GitHub、贡献者、Discord、X、邮箱排列，各自打开对应地址", async () => {
		const { openExternal } = await renderAbout();
		const buttons = screen
			.getAllByRole("button")
			.filter((button) =>
				[
					settings.aboutWebsiteAction,
					settings.githubStarAction,
					settings.aboutContributorsAction,
					settings.aboutDiscordAction,
					settings.aboutXAction,
					settings.aboutEmailAction,
				].includes(button.textContent ?? ""),
			);
		for (const button of buttons) fireEvent.click(button);
		expect(openExternal.mock.calls.map(([url]) => url)).toEqual([
			"https://www.openvetta.com",
			"https://github.com/openvetta/open-vetta",
			"https://www.openvetta.com/contributors",
			"https://discord.gg/qGqkk22Vg9",
			"https://x.com/openvetta",
			"mailto:support@openvetta.com",
		]);
	});
});
