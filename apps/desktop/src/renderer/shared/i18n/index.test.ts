// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LanguageState } from "@/shared/i18n/config";

describe("renderer i18n lazy locale loading", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("ensureI18nReady loads the active language bundle and translates immediately", async () => {
		let onChangedListener: ((state: LanguageState) => void) | undefined;
		vi.stubGlobal("vetta", {
			i18n: {
				initialState: { preference: "zh", language: "zh" },
				onLanguageChanged: (listener: (state: LanguageState) => void) => {
					onChangedListener = listener;
					return () => {};
				},
			},
		});

		const { ensureI18nReady, i18n, isLocaleBundleLoaded } = await import("./index");
		await ensureI18nReady();

		expect(isLocaleBundleLoaded("zh")).toBe(true);
		expect(i18n.language).toBe("zh");
		expect(i18n.t("abilities:status.builtin")).toBe("内建");
		expect(document.documentElement.lang).toBe("zh");

		// Switching language dynamically loads English and updates document lang.
		onChangedListener?.({ preference: "en", language: "en" });
		await vi.waitFor(() => {
			expect(i18n.language).toBe("en");
			expect(document.documentElement.lang).toBe("en");
		});
		expect(isLocaleBundleLoaded("en")).toBe(true);
		expect(i18n.t("abilities:status.builtin")).toBe("Built-in");
	});

	it("changeLanguage loads an unloaded target language before resolving", async () => {
		vi.stubGlobal("vetta", {
			i18n: {
				initialState: { preference: "zh", language: "zh" },
				onLanguageChanged: () => () => {},
			},
		});

		const { ensureI18nReady, i18n } = await import("./index");
		await ensureI18nReady();
		await i18n.changeLanguage("en");

		expect(i18n.t("abilities:status.builtin")).toBe("Built-in");
	});
});
