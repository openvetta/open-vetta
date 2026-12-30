// @vitest-environment jsdom
import type { SponsorInfo } from "@preload/api.js";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDefaultStore } from "jotai";
import { Toaster } from "../components/ui/Toaster";
import { toastsAtom } from "../store/toast-atoms";
import { SponsorWelcomeToast } from "./SponsorWelcomeToast";

const language = vi.hoisted(() => ({ current: "zh" }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: language.current } }),
}));

const ACME: SponsorInfo = {
	id: "acme",
	name: "Acme",
	tagline: { zh: "一句话", en: "One line" },
	icon: "data:image/png;base64,AA==",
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
	getDefaultStore().set(toastsAtom, []);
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

const Page = ({ open = true }: { open?: boolean }) => (
	<>
		{open && <SponsorWelcomeToast />}
		<Toaster />
	</>
);
/** 收起有退场动效，以提示列表为准。 */
const shown = () => getDefaultStore().get(toastsAtom).map((toast) => toast.message);

describe("SponsorWelcomeToast", () => {
	it("关闭后不再出现，换一家赞助商才会再介绍一次", async () => {
		render(<Page />);
		await userEvent.click(await screen.findByRole("button", { name: "actions.close" }));
		expect(shown()).not.toContain("一句话");
		expect(opened).toEqual([]);
		cleanup();

		sponsors = [ACME, { ...ACME, id: "other", name: "Other", tagline: { zh: "另一家", en: "Other" } }];
		render(<Page />);
		expect(await screen.findByText("另一家")).toBeTruthy();
		expect(shown()).not.toContain("一句话");
	});

	it("点开详情也算看过", async () => {
		render(<Page />);
		await userEvent.click(await screen.findByRole("button", { name: "sponsor.learnMore" }));
		expect(opened).toEqual(["https://acme.test/?from=welcome"]);
		expect(shown()).not.toContain("一句话");
	});

	it("已经配置过的用户看不到", async () => {
		sponsors = [{ ...ACME, configured: true }];
		render(<Page />);
		await act(async () => {});
		expect(shown()).not.toContain("一句话");
	});

	it("标明赞助，文案跟随界面语言", async () => {
		language.current = "en";
		render(<Page />);
		expect(await screen.findByText("One line")).toBeTruthy();
		expect(screen.getByText("Acme · sponsor.badge")).toBeTruthy();
	});

	it("没有配置这个展示位时不出现，远程下线后立即消失", async () => {
		const { welcome: _welcome, ...links } = ACME.links;
		sponsors = [{ ...ACME, links }];
		render(<Page />);
		await act(async () => {});
		expect(shown()).toEqual([]);

		sponsors = [ACME];
		await act(async () => notifyChanged());
		expect(screen.getByText("一句话")).toBeTruthy();
		sponsors = [];
		await act(async () => notifyChanged());
		expect(shown()).toEqual([]);
	});

	it("离开页面时收起但不算看过，回来还会出现", async () => {
		const { rerender } = render(<Page />);
		expect(await screen.findByText("一句话")).toBeTruthy();
		rerender(<Page open={false} />);
		expect(shown()).toEqual([]);
		rerender(<Page />);
		await waitFor(() => expect(shown()).toEqual(["一句话"]));
	});
});
