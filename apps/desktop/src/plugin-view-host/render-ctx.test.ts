import type { PluginI18nContextValue, PluginToolCallSlotContribution } from "@vetta-org/plugin-sdk";
import { describe, expect, it, vi } from "vitest";
import { createLocaleStore } from "./locale-store";
import type { NativeBridge } from "./native-bridge";
import type { RemotePluginBundle } from "./protocol";
import { createRenderOnlyContext } from "./render-ctx";

const bundle: RemotePluginBundle = {
	id: "demo-plugin",
	version: "2.0.0",
	revision: "2.0.0",
	remoteName: "demo_plugin",
	expose: "./plugin",
	entry: "dist/mf-manifest.json",
	styles: [],
	locales: {},
	defaultLocale: "en",
	permissions: ["storage.read", "ui.slot.tool-call"],
};

const defaultCatalogs: PluginI18nContextValue = {
	locales: { en: { hello: "Hello {{name}}" }, zh: { hello: "你好 {{name}}" } },
	defaultLocale: "en",
};

function setup(catalogs: PluginI18nContextValue = defaultCatalogs) {
	const bridge = {
		post: vi.fn(),
		call: vi.fn().mockResolvedValue("stored"),
		sendPrompt: vi.fn().mockResolvedValue({ status: "sent" }),
		notify: vi.fn(),
		receive: vi.fn(),
	} satisfies NativeBridge;
	const locale = createLocaleStore("en");
	const { ctx, toolCallSlots } = createRenderOnlyContext({ bundle, bridge, locale, catalogs });
	return { ctx, toolCallSlots, bridge, locale };
}

const slot = (toolName: string): PluginToolCallSlotContribution => ({ id: toolName, toolName, component: () => null });

describe("render-only plugin context: what the plugin gets", () => {
	it("captures the tool call views a plugin registers and drops them on dispose", () => {
		const { ctx, toolCallSlots } = setup();
		const first = slot("render_ui");
		const second = slot("render_html");

		const disposable = ctx.ui.registerToolCallSlot(first);
		ctx.ui.registerToolCallSlot(second);
		expect(toolCallSlots).toEqual([first, second]);

		disposable.dispose();
		expect(toolCallSlots).toEqual([second]);
	});

	it("tells the plugin who it is and what it may do", () => {
		const { ctx } = setup();

		expect(ctx.plugin).toEqual({ id: "demo-plugin", version: "2.0.0" });
		expect(ctx.permissions.has("storage.read")).toBe(true);
		expect(ctx.permissions.has("storage.write")).toBe(false);
		expect(() => ctx.permissions.require("storage.read")).not.toThrow();
		expect(() => ctx.permissions.require("storage.write")).toThrow("Plugin permission denied: storage.write");
	});

	it("lets activation register everything else without failing", () => {
		const { ctx } = setup();
		const delivered: unknown[] = [];
		const handler = (...args: unknown[]) => {
			delivered.push(args);
		};

		const disposables = [
			ctx.agent.registerTool({} as never),
			ctx.agent.registerSystemPromptProvider({} as never),
			ctx.conversation.on(handler),
			ctx.ui.registerGlobalSlot({} as never),
			ctx.onAgentModeChanged(handler),
			ctx.ui.onSidebarStateChanged(handler),
			ctx.conversation.onGenerationMetrics(handler),
		];

		for (const disposable of disposables) {
			expect(() => (disposable as { dispose(): void }).dispose()).not.toThrow();
		}
		expect(delivered).toEqual([]);
	});

	it("rejects calls it cannot serve and says so", async () => {
		const { ctx } = setup();

		await expect(ctx.fs.readFile("/etc/hosts" as never)).rejects.toThrow(
			"ctx.fs.readFile is not available on mobile",
		);
		await expect(ctx.ui.openActivityTab("x" as never)).rejects.toThrow("not available on mobile");
		await expect(ctx.storage.commit([])).rejects.toThrow("ctx.storage.commit is not available on mobile");
		await expect(ctx.conversation.createSession("/tmp")).rejects.toThrow("not available on mobile");
	});

	it("does not look like a promise itself, so awaiting the context or a namespace does not hang", async () => {
		const { ctx } = setup();

		expect((await Promise.resolve(ctx)) === ctx).toBe(true);
		expect((await Promise.resolve(ctx.agent)) === ctx.agent).toBe(true);
	});

	it("prints as the path of the member instead of throwing when it ends up in a log line", () => {
		const { ctx } = setup();

		expect(`${ctx.agent}`).toBe("ctx.agent");
		expect(String(ctx.fs.readFile)).toBe("ctx.fs.readFile");
	});

	it("does not leave an unhandled rejection behind a call nobody awaits", async () => {
		const { ctx } = setup();
		const unhandled: unknown[] = [];
		const onUnhandled = (reason: unknown) => {
			unhandled.push(reason);
		};
		process.on("unhandledRejection", onUnhandled);

		void ctx.fs.readFile("x" as never);
		await new Promise((resolve) => setTimeout(resolve, 20));

		process.off("unhandledRejection", onUnhandled);
		expect(unhandled).toEqual([]);
	});
});

describe("render-only plugin context: what native receives", () => {
	it("forwards storage reads and writes as plugin calls with the plugin's own id", async () => {
		const { ctx, bridge } = setup();

		await expect(ctx.storage.readFile("interactions/a.json", "utf8")).resolves.toBe("stored");
		await ctx.storage.writeFile("interactions/a.json", "{}", "utf8");
		await ctx.storage.list("interactions/");
		await ctx.storage.list();

		expect(bridge.call.mock.calls).toEqual([
			["demo-plugin", "storage.readFile", ["interactions/a.json", "utf8"]],
			["demo-plugin", "storage.writeFile", ["interactions/a.json", "{}", "utf8"]],
			["demo-plugin", "storage.list", ["interactions/"]],
			["demo-plugin", "storage.list", []],
		]);
	});

	it("drops trailing undefined arguments, which JSON would turn into null", async () => {
		const { ctx, bridge } = setup();

		await ctx.storage.list(undefined);

		expect(bridge.call.mock.calls).toEqual([["demo-plugin", "storage.list", []]]);
		expect(JSON.parse(JSON.stringify(bridge.call.mock.calls[0]?.[2]))).toEqual([]);
	});

	it("surfaces the permission error the desktop plugin context threw", async () => {
		const { ctx, bridge } = setup();
		bridge.call.mockRejectedValueOnce(new Error("Plugin permission denied: storage.write"));

		await expect(ctx.storage.writeFile("a", "b", "utf8")).rejects.toThrow("Plugin permission denied: storage.write");
	});

	it("hands prompts to native and returns its receipt", async () => {
		const { ctx, bridge } = setup();
		bridge.sendPrompt.mockResolvedValueOnce({ status: "queued", queueItemId: "q1" });

		await expect(ctx.conversation.sendPrompt("Plan it")).resolves.toEqual({ status: "queued", queueItemId: "q1" });

		expect(bridge.sendPrompt.mock.calls).toEqual([["Plan it"]]);
	});

	it("turns notify into a native notification, defaulting an error cause to the error variant", () => {
		const { ctx, bridge } = setup();

		ctx.ui.notify({ message: "Saved" });
		ctx.ui.notify({ message: "Careful", variant: "warning" });
		ctx.ui.notify({ message: "Could not send", error: new Error("boom") });

		expect(bridge.notify.mock.calls).toEqual([
			["Saved", undefined],
			["Careful", "warning"],
			["Could not send", "error"],
		]);
	});
});

describe("render-only plugin context: i18n", () => {
	it("resolves keys against the plugin's catalogs at the current locale and follows locale changes", () => {
		const { ctx, locale } = setup();
		const seen: string[] = [];
		ctx.i18n.onChange((next) => seen.push(next));

		expect(ctx.i18n.locale).toBe("en");
		expect(ctx.i18n.t("hello", { name: "Ada" })).toBe("Hello Ada");

		locale.set("zh");
		expect(ctx.i18n.locale).toBe("zh");
		expect(ctx.i18n.t("hello", { name: "Ada" })).toBe("你好 Ada");
		expect(seen).toEqual(["zh"]);
	});

	it("falls back to the default locale, then to the bare key", () => {
		const { ctx, locale } = setup({ locales: { en: { only: "Only English" } }, defaultLocale: "en" });
		locale.set("zh");

		expect(ctx.i18n.t("only")).toBe("Only English");
		expect(ctx.i18n.t("missing")).toBe("missing");
	});

	it("stops calling a listener once it is disposed", () => {
		const { ctx, locale } = setup();
		const seen: string[] = [];

		ctx.i18n.onChange((next) => seen.push(next)).dispose();
		locale.set("zh");

		expect(seen).toEqual([]);
	});
});
