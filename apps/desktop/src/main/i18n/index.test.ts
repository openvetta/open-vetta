import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
	app: {
		getSystemLocale: () => "zh-CN",
		getLocale: () => "zh-CN",
	},
}));

vi.mock("../config/desktop-config-store.js", () => ({
	readConfigSync: () => ({ language: "zh" }),
}));

import { applyLanguagePreference, initAppLanguage, mainT, onAppLanguageChanged } from "./index.js";

describe("main i18n minimal resource bundle", () => {
	it("resolves all namespaces used by main process synchronously in zh and en", () => {
		initAppLanguage();
		expect(mainT("tray.showWindow")).not.toBe("tray.showWindow");
		expect(mainT("automation:notify.noEndpoint")).not.toBe("notify.noEndpoint");
		expect(mainT("automation:notify.claw.send_failed", { detail: "boom" })).toContain("boom");
		expect(mainT("common:manageApproval.webhook.botSuffix")).not.toBe("manageApproval.webhook.botSuffix");
		expect(mainT("settings:whTestTitle")).not.toBe("whTestTitle");
		expect(mainT("settings:whTestText", { time: "12:00" })).toContain("12:00");

		applyLanguagePreference("en");
		expect(mainT("tray.showWindow")).toBe("Show Window");
		expect(mainT("common:manageApproval.webhook.botSuffix")).not.toBe("manageApproval.webhook.botSuffix");
		expect(mainT("settings:whTestTitle")).not.toBe("whTestTitle");
	});

	it("notifies language listeners only when the resolved language actually changes", () => {
		initAppLanguage();
		const listener = vi.fn();
		const unsubscribe = onAppLanguageChanged(listener);
		try {
			applyLanguagePreference("zh");
			expect(listener).not.toHaveBeenCalled();
			applyLanguagePreference("en");
			expect(listener).toHaveBeenCalledExactlyOnceWith("en");
			applyLanguagePreference("en");
			expect(listener).toHaveBeenCalledTimes(1);
		} finally {
			unsubscribe();
		}
	});
});
