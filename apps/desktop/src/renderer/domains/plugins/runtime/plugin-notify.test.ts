// @vitest-environment jsdom
import type { InstalledPlugin } from "@preload/api";
import { i18n } from "@shared/i18n";
import { localModelsConfigAtom } from "@shared/store/model-catalog-atoms";
import { dismissToast, toastsAtom } from "@shared/store/toast-atoms";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../shared/i18n/locales/en/settings.json";
import zh from "../../../../shared/i18n/locales/zh/settings.json";

/** 路由是外部边界：记下用户当前被带到的页面。 */
const location = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("../../../router", () => ({
	router: {
		navigate: async (target: unknown) => {
			location.current = target;
		},
	},
}));

import { createPluginAiError } from "./plugin-ai-error";
import { createPluginNotify } from "./plugin-notify";

const store = getDefaultStore();
const plugin = { id: "demo", name: "Demo", activeVersion: "1.0.0" } as unknown as InstalledPlugin;
const toasts = () => store.get(toastsAtom);

beforeEach(async () => {
	location.current = null;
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
		let clipboard = "";
		const writeText = async (text: string) => {
			clipboard = text;
		};
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

		createPluginNotify(plugin, "s")({ message: "failed", error: new Error("provider down") });

		expect(toasts()).toMatchObject([{ message: "failed", variant: "error", durationMs: 0, action: { label } }]);
		toasts()[0]?.action?.onClick();
		expect(clipboard).toMatch(/Plugin: demo@1\.0\.0[\s\S]*provider down/);
	});
});

describe("插件系统通知", () => {
	const withPermissions = (permissions: InstalledPlugin["permissions"]): InstalledPlugin => ({
		...plugin,
		permissions,
		grantedPermissions: permissions,
	});
	/** 系统通知中心是外部边界：记下发出去的内容。 */
	let delivered: unknown[];

	beforeEach(() => {
		delivered = [];
		const showSystemNotification = async (sessionId: string, notification: object) => {
			delivered.push({ sessionId, ...notification });
		};
		Object.assign(window, { vetta: { pluginHost: { showSystemNotification } } });
	});

	it("同时显示应用内提示，并带上要打开的视图；更新进度不会再发一条", () => {
		const openView = { viewId: "main", params: { site: "acme" } };
		const handle = createPluginNotify(
			withPermissions(["notifications.system"]),
			"s",
		)({ message: "掉出索引", system: true, openView });

		expect(toasts()).toMatchObject([{ message: "掉出索引", action: { label: "查看" } }]);
		expect(delivered).toEqual([{ sessionId: "s", title: "Demo", message: "掉出索引", openView }]);

		handle.update({ message: "正在复查" });
		expect(delivered).toHaveLength(1);
		handle.update({ message: "已恢复", system: true });
		expect(delivered).toMatchObject([{ message: "掉出索引" }, { message: "已恢复" }]);
	});

	it("没有权限时拒绝，不留下半截提示", () => {
		expect(() => createPluginNotify(withPermissions([]), "s")({ message: "x", system: true })).toThrow(
			"notifications.system",
		);
		expect(toasts()).toEqual([]);
	});
});

describe("插件遇到模型配置问题", () => {
	const settings = (section: string) => ({ to: "/settings/$tab", params: { tab: "models" }, search: { section } });

	it("没有模型时说明原因，点按钮去添加模型", () => {
		const error = createPluginAiError({ code: "model-not-configured" }, "default");

		createPluginNotify(plugin, "s")({ message: "优化失败。", variant: "error", error });

		expect(toasts()).toMatchObject([
			{
				title: "Demo",
				message: "优化失败。\n还没有可用的模型，请先添加一个。",
				variant: "warning",
				durationMs: 0,
				action: { label: "去添加模型" },
			},
		]);
		toasts()[0]?.action?.onClick();
		expect(location.current).toEqual(settings("models-preset-providers"));
	});

	it("跟随默认的模型失效时去默认模型设置", () => {
		const error = createPluginAiError({ code: "model-unavailable", modelKey: "acme/gone" }, "default");

		createPluginNotify(plugin, "s")({ message: "失败", error });

		expect(toasts()[0]?.message).toContain("模型 acme/gone 已不可用");
		toasts()[0]?.action?.onClick();
		expect(location.current).toEqual(settings("models-default"));
	});

	it("插件自己选的模型失效时打开插件给的入口，没给入口就不显示按钮", () => {
		const error = createPluginAiError({ code: "model-unavailable", modelKey: "acme/gone" }, "request");
		let pluginSettingsOpen = false;
		const openPluginSettings = () => {
			pluginSettingsOpen = true;
		};
		const notify = createPluginNotify(plugin, "s");

		notify({ message: "失败", error });
		expect(toasts()[0]?.message).toContain("请在插件里换一个");
		expect(toasts()[0]?.action).toBeUndefined();

		notify({ message: "失败", error, modelSettingsAction: openPluginSettings });
		expect(toasts()[0]?.action?.label).toBe("更换模型");
		toasts()[0]?.action?.onClick();
		expect(pluginSettingsOpen).toBe(true);
		expect(location.current).toBeNull();
	});

	it("缺凭据时用服务商的显示名，并按界面语言给出文案", async () => {
		await i18n.changeLanguage("en");
		store.set(localModelsConfigAtom, { providers: { acme: { displayName: "Acme Cloud" } } });
		const error = createPluginAiError(
			{ code: "credentials-missing", modelKey: "acme/fast", provider: "acme" },
			"default",
		);

		createPluginNotify(plugin, "s")({ message: "Failed.", error });

		expect(toasts()[0]?.message).toBe(
			"Failed.\nAcme Cloud has no usable credentials. Enter an API key or sign in again.",
		);
		expect(toasts()[0]?.action?.label).toBe("Open settings");
	});

	it("后台插件反复失败只留一条提示，不同插件互不覆盖", () => {
		const error = createPluginAiError({ code: "model-not-configured" }, "default");
		const notify = createPluginNotify(plugin, "s");

		notify({ message: "第一次", error });
		notify({ message: "第二次", error });
		createPluginNotify({ ...plugin, id: "other" }, "s2")({ message: "另一个插件", error });

		expect(toasts().map((toast) => toast.message.split("\n")[0])).toEqual(["第二次", "另一个插件"]);
	});

	it("插件把错误包了一层，或已把原因写进提示时也不重复、不漏掉引导", () => {
		const cause = createPluginAiError({ code: "model-not-configured" }, "default");

		createPluginNotify(
			plugin,
			"s",
		)({
			message: `生成失败：${cause.message}`,
			error: new Error("wrapped", { cause }),
		});

		expect(toasts()[0]).toMatchObject({ message: `生成失败：${cause.message}`, action: { label: "去添加模型" } });
	});

	it("进度提示原地更新到完成，不叠加", () => {
		const progress = createPluginNotify(plugin, "s")({ message: "扫描中", durationMs: 0 });

		expect(progress.update({ message: "扫描中 50%" })).toBe(true);
		expect(progress.update({ message: "扫描完成", variant: "success", durationMs: 4000 })).toBe(true);
		expect(toasts()).toMatchObject([{ message: "扫描完成", variant: "success", durationMs: 4000 }]);

		progress.close();
		expect(toasts()).toEqual([]);
		progress.close();
	});

	it("进度失败时带上原始错误与复制堆栈", () => {
		const progress = createPluginNotify(plugin, "s")({ message: "扫描中", durationMs: 0 });
		progress.update({ message: "扫描失败", error: new Error("boom") });
		expect(toasts()).toMatchObject([{ message: "扫描失败", variant: "error", action: { label: "复制堆栈" } }]);
	});

	it("用户已关掉的提示不会被更新重新弹出来", () => {
		const progress = createPluginNotify(plugin, "s")({ message: "扫描中", durationMs: 0 });
		dismissToast(toasts()[0]?.id ?? "");
		expect(progress.update({ message: "扫描完成" })).toBe(false);
		expect(toasts()).toEqual([]);
	});

	it("插件停用时收掉没人再更新的进度提示，保留报错", () => {
		const disposers: Array<() => void> = [];
		const notify = createPluginNotify(plugin, "s", disposers);
		notify({ message: "扫描中", durationMs: 0 });
		notify({ message: "失败", error: new Error("boom") });
		for (const dispose of disposers) dispose();
		expect(toasts().map((toast) => toast.message)).toEqual(["失败"]);
	});
});
