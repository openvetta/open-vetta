// @vitest-environment jsdom
import type { InstalledPlugin } from "@preload/api";
import { i18n } from "@shared/i18n";
import { toastsAtom } from "@shared/store/toast-atoms";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../shared/i18n/locales/en/settings.json";
import zh from "../../../../shared/i18n/locales/zh/settings.json";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("../../../router", () => ({ router: { navigate } }));

import { createPluginNotify } from "./plugin-notify";

const store = getDefaultStore();
const plugin = { id: "demo", name: "Demo", activeVersion: "1.0.0" } as unknown as InstalledPlugin;
const toasts = () => store.get(toastsAtom);

beforeEach(async () => {
	navigate.mockClear();
	store.set(toastsAtom, []);
	if (!i18n.isInitialized) await i18n.init({ lng: "zh", resources: {}, interpolation: { escapeValue: false } });
	i18n.addResourceBundle("zh", "settings", zh, true, true);
	i18n.addResourceBundle("en", "settings", en, true, true);
	await i18n.changeLanguage("zh");
	vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("插件通知", () => {
	it("普通提示不带按钮，自动消失", () => {
		createPluginNotify(plugin, "s")({ message: "已保存", variant: "success" });

		expect(toasts()).toMatchObject([{ title: "Demo", message: "已保存", variant: "success", durationMs: 4000 }]);
		expect(toasts()[0]?.action).toBeUndefined();
	});

	it.each([
		["zh", "复制堆栈"],
		["en", "Copy stack trace"],
	])("程序错误保留到手动关闭，并按界面语言（%s）提供复制堆栈", async (language, label) => {
		await i18n.changeLanguage(language);
		const writeText = vi.fn(async () => undefined);
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

		createPluginNotify(plugin, "s")({ message: "failed", error: new Error("provider down") });

		expect(toasts()).toMatchObject([{ message: "failed", variant: "error", durationMs: 0, action: { label } }]);
		toasts()[0]?.action?.onClick();
		expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/Plugin: demo@1\.0\.0[\s\S]*provider down/));
	});
});
