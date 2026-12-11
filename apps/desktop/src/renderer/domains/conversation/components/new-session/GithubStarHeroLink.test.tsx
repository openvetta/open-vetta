// @vitest-environment jsdom
/**
 * 新会话页问候语末尾的「给 Vetta 点 Star」：默认显示，点了打开仓库；外观设置里关掉后不再出现，且记住选择。
 */
import { VETTA_GITHUB_URL } from "@shared/github";
import { newSessionGithubStarVisibleAtom } from "@shared/store/atoms";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GithubStarHeroLink } from "./GithubStarHeroLink";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

const STORAGE_KEY = "vetta-new-session-github-star";

function stubShell() {
	const openedUrls: string[] = [];
	const openExternal = async (url: string) => {
		openedUrls.push(url);
	};
	(window as unknown as { vetta: unknown }).vetta = { shell: { openExternal } };
	return openedUrls;
}

describe("GithubStarHeroLink", () => {
	afterEach(() => localStorage.removeItem(STORAGE_KEY));

	it("默认显示，点击打开 Vetta 的 GitHub 仓库", async () => {
		const openedUrls = stubShell();
		const view = render(
			<Provider store={createStore()}>
				<GithubStarHeroLink />
			</Provider>,
		);

		await userEvent.click(view.getByRole("button", { name: "githubStar.title" }));

		expect(view.getByText("githubStar.label")).toBeTruthy();
		expect(openedUrls).toEqual([VETTA_GITHUB_URL]);
	});

	it("关掉后不渲染，重新打开应用也保持关闭", () => {
		const store = createStore();
		store.set(newSessionGithubStarVisibleAtom, false);
		const view = render(
			<Provider store={store}>
				<GithubStarHeroLink />
			</Provider>,
		);
		expect(view.queryByRole("button", { name: "githubStar.title" })).toBeNull();
		view.unmount();

		const reopened = render(
			<Provider store={createStore()}>
				<GithubStarHeroLink />
			</Provider>,
		);
		expect(reopened.queryByRole("button", { name: "githubStar.title" })).toBeNull();
	});
});
