// @vitest-environment jsdom
import type { SponsorInfo } from "@preload/api.js";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SponsorBanners } from "./SponsorBanners";
import { SponsorWelcomeCard } from "./SponsorWelcomeCard";

const language = vi.hoisted(() => ({ current: "zh" }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: language.current } }),
}));

const ACME: SponsorInfo = {
	id: "acme",
	name: "Acme",
	tagline: { zh: "一句话", en: "One line" },
	description: { zh: "介绍", en: "About" },
	logo: { light: "data:image/png;base64,AA==", dark: "data:image/png;base64,AA==" },
	links: { welcome: "https://acme.test/?from=welcome", "provider-card": "https://acme.test/?from=card" },
	configured: false,
};
let sponsors: SponsorInfo[];
let notifyChanged: () => void;
let opened: string[];

beforeEach(() => {
	sponsors = [ACME];
	language.current = "zh";
	opened = [];
	localStorage.clear();
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			sponsors: {
				list: async () => sponsors,
				onChanged: (handler: () => void) => {
					notifyChanged = handler;
					return () => {};
				},
			},
			shell: { openExternal: async (url: string) => void opened.push(url) },
		},
	});
});
afterEach(cleanup);

describe("SponsorBanners", () => {
	it("标明赞助，点击打开这个展示位自己的链接", async () => {
		render(<SponsorBanners placement="provider-card" />);
		await userEvent.click(await screen.findByRole("button", { name: "sponsor.badge · Acme" }));
		expect(screen.getByText("sponsor.badge")).toBeTruthy();
		expect(opened).toEqual(["https://acme.test/?from=card"]);
	});

	it("跟随界面语言", async () => {
		language.current = "en";
		render(<SponsorBanners placement="provider-card" />);
		expect(await screen.findByText("One line")).toBeTruthy();
	});

	it("没有配置的展示位不出现，远程下线后立即消失", async () => {
		const { container } = render(<SponsorBanners placement="update" />);
		await act(async () => {});
		expect(container.innerHTML).toBe("");
		cleanup();

		render(<SponsorBanners placement="provider-card" />);
		await screen.findByText("一句话");
		sponsors = [];
		await act(async () => notifyChanged());
		expect(screen.queryByText("一句话")).toBeNull();
	});
});

describe("SponsorWelcomeCard", () => {
	it("关闭后不再出现，换一家赞助商才会再介绍一次", async () => {
		render(<SponsorWelcomeCard />);
		await userEvent.click(await screen.findByRole("button", { name: "sponsor.close" }));
		expect(screen.queryByText("一句话")).toBeNull();
		expect(opened).toEqual([]);
		cleanup();

		sponsors = [ACME, { ...ACME, id: "other", name: "Other", tagline: { zh: "另一家", en: "Other" } }];
		render(<SponsorWelcomeCard />);
		expect(await screen.findByText("另一家")).toBeTruthy();
		expect(screen.queryByText("一句话")).toBeNull();
	});

	it("点开详情也算看过", async () => {
		render(<SponsorWelcomeCard />);
		await userEvent.click(await screen.findByRole("button", { name: "sponsor.learnMore" }));
		expect(opened).toEqual(["https://acme.test/?from=welcome"]);
		expect(screen.queryByText("一句话")).toBeNull();
	});

	it("已经配置过的用户看不到", async () => {
		sponsors = [{ ...ACME, configured: true }];
		render(<SponsorWelcomeCard />);
		await act(async () => {});
		expect(screen.queryByText("一句话")).toBeNull();
	});
});
