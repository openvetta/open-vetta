// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("./App", () => ({ RootLayout: () => null }));
vi.mock("./route-page-loaders", () => {
	const page = async () => ({ default: () => null });
	return {
		loadAbilitiesPage: page,
		loadAutomationPage: page,
		loadBatchTasksPage: page,
		loadChatPage: page,
		loadKnowledgeBasePage: page,
		loadNewSessionPage: page,
		loadPluginWorkspaceViewRoute: page,
		loadSettingsPage: page,
	};
});

import { router } from "./router";

async function landingOf(path: string): Promise<string> {
	await router.navigate({ to: path as never });
	await router.load();
	return router.state.location.pathname;
}

describe("links to the retired agent pages", () => {
	it.each(["/agents", "/agent-teams"])(
		"%s lands on the abilities page, where converted agents now live",
		async (path) => {
			expect(await landingOf(path)).toBe("/abilities");
		},
	);

	it("does not redirect an ordinary page", async () => {
		expect(await landingOf("/automation")).toBe("/automation");
	});
});
