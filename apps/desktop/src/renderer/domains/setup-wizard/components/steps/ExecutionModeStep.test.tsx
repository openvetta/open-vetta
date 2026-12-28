// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import zhChat from "@/shared/i18n/locales/zh/chat.json";
import zhCommon from "@/shared/i18n/locales/zh/common.json";
import { ExecutionModeStep } from "./ExecutionModeStep";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

async function openStepOn(platform: string): Promise<string> {
	vi.stubGlobal("vetta", {
		config: { get: async () => ({ sandbox: { status: "unavailable", platform, reason: "binary_not_found" } }) },
	});
	const i18n = createInstance();
	await i18n.use(initReactI18next).init({
		lng: "zh",
		ns: ["common", "chat"],
		resources: { zh: { common: zhCommon, chat: zhChat } },
	});
	render(
		<I18nextProvider i18n={i18n}>
			<ExecutionModeStep />
		</I18nextProvider>,
	);
	return (await screen.findByText(/未找到沙盒组件/)).textContent ?? "";
}

describe("引导页的沙盒缺失提示", () => {
	it("Windows 上不提 Linux 的依赖", async () => {
		expect(await openStepOn("win32")).not.toMatch(/linux|bubblewrap/i);
	});

	it("Linux 上说明需要 bubblewrap", async () => {
		expect(await openStepOn("linux")).toContain("bubblewrap");
	});
});
