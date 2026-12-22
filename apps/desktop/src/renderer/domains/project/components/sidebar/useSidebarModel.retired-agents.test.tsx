// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
	useMatches: () => [{ pathname: "/" }],
	useNavigate: () => async () => undefined,
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../../plugins/runtime/plugin-i18n", () => ({ usePluginTextResolver: () => (_: string, raw: string) => raw }));
vi.mock("../../hooks/useNewChatNavigation", () => ({ useNewChatNavigation: () => () => undefined }));

import { SIDEBAR_NAV_LAYOUT_STORAGE_KEY, SIDEBAR_NAV_LAYOUT_VERSION } from "./sidebar-nav-layout";
import { useSidebarModel } from "./useSidebarModel";

function sidebarKeys() {
	const { result } = renderHook(() => useSidebarModel({ onCollapse: () => undefined }));
	return {
		pinned: result.current.navItems.map((item) => item.key),
		more: result.current.moreNavItems.map((item) => item.key),
		labels: [...result.current.navItems, ...result.current.moreNavItems].map((item) => item.label),
	};
}

afterEach(() => localStorage.clear());

describe("sidebar after the agent profiles were retired", () => {
	it("offers no Agents entry on a fresh install", () => {
		const keys = sidebarKeys();
		expect(keys.pinned).toEqual(["new-session", "/abilities"]);
		expect([...keys.pinned, ...keys.more]).not.toContain("/agents");
		expect(keys.labels).not.toContain("sidebar.nav.agents");
	});

	it("drops the Agents entry a user had pinned, without losing their other pins", () => {
		localStorage.setItem(
			SIDEBAR_NAV_LAYOUT_STORAGE_KEY,
			JSON.stringify({ version: SIDEBAR_NAV_LAYOUT_VERSION, pinned: ["/agents", "/automation"], more: ["/abilities"] }),
		);
		const keys = sidebarKeys();
		expect(keys.pinned).toEqual(["new-session", "/automation"]);
		expect(keys.more).toContain("/abilities");
		expect([...keys.pinned, ...keys.more]).not.toContain("/agents");
	});
});
