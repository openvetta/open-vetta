// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import enChat from "@/shared/i18n/locales/en/chat.json";
import zhChat from "@/shared/i18n/locales/zh/chat.json";
import { useExecutionModeMigrationModel } from "./useExecutionModeMigrationModel";

vi.mock("@domains/setup-wizard", () => ({ isSetupWizardCompleted: () => true }));

afterEach(() => vi.unstubAllGlobals());

async function reasonShownOn(platform: string, lng: "zh" | "en"): Promise<string | null> {
	vi.stubGlobal("vetta", {
		config: {
			get: async () => ({
				defaultExecutionMode: "full-access",
				executionModeDefaultSource: "legacy-unconfirmed",
				sandbox: { status: "unavailable", platform, reason: "binary_not_found" },
			}),
		},
	});
	const i18n = createInstance();
	await i18n.use(initReactI18next).init({
		lng,
		ns: ["settings", "chat"],
		resources: { zh: { settings: {}, chat: zhChat }, en: { settings: {}, chat: enChat } },
	});
	const wrapper = ({ children }: { children: ReactNode }) => <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
	const { result } = renderHook(() => useExecutionModeMigrationModel(), { wrapper });
	await waitFor(() => expect(result.current.open).toBe(true));
	return result.current.sandboxUnavailableReason;
}

describe("沙盒组件缺失的提示按系统区分", () => {
	it.each(["win32", "darwin"])("%s 上不提 Linux 的依赖", async (platform) => {
		expect(await reasonShownOn(platform, "zh")).toBe("未找到沙盒组件");
		expect(await reasonShownOn(platform, "en")).toBe("sandbox component was not found");
	});

	it("Linux 上说明需要 bubblewrap", async () => {
		expect(await reasonShownOn("linux", "zh")).toContain("bubblewrap");
		expect(await reasonShownOn("linux", "en")).toContain("bubblewrap");
	});
});
