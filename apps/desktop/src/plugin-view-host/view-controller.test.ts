import type { PluginToolCallSlotToolCall } from "@vetta-org/plugin-sdk";
import { describe, expect, it, vi } from "vitest";
import { createLocaleStore } from "./locale-store";
import type { NativeBridge } from "./native-bridge";
import type { ActivatedPlugin } from "./plugin-activation";
import type { RemotePluginBundle, RenderMessage } from "./protocol";
import { createViewController } from "./view-controller";

const bundle = (revision = "1.0.0"): RemotePluginBundle => ({
	id: "demo",
	version: revision,
	revision,
	remoteName: "demo",
	expose: "./plugin",
	entry: "dist/mf-manifest.json",
	styles: [],
	locales: {},
	defaultLocale: "en",
	permissions: [],
});

const toolCall = (patch: Partial<PluginToolCallSlotToolCall> = {}): PluginToolCallSlotToolCall => ({
	toolCallId: "c1",
	toolName: "render_ui",
	args: {},
	status: "success",
	...patch,
});

const render = (patch: Partial<RenderMessage> = {}): RenderMessage => ({
	type: "render",
	view: bundle(),
	toolCall: toolCall(),
	locale: "en",
	mode: "light",
	...patch,
});

const slot = (toolName: string) => ({ id: toolName, toolName, component: () => null });
const plugin = (...toolNames: string[]): ActivatedPlugin => ({
	toolCallSlots: toolNames.map(slot),
	i18n: { locales: {}, defaultLocale: "en" },
});

function recordingActivate(result: () => Promise<ActivatedPlugin> = async () => plugin("render_ui", "render_html")) {
	const revisions: string[] = [];
	return {
		revisions,
		activate: (view: RemotePluginBundle) => {
			revisions.push(view.revision);
			return result();
		},
	};
}

function setup(activate: (view: RemotePluginBundle) => Promise<ActivatedPlugin> = recordingActivate().activate) {
	const post = vi.fn();
	const applyMode = vi.fn();
	const locale = createLocaleStore("en");
	const bridge = { post } as unknown as NativeBridge;
	const controller = createViewController({ bridge, locale, applyMode, activate });
	return { controller, post, applyMode, locale, activate };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("view controller", () => {
	it("activates the plugin once and only swaps props on later renders", async () => {
		const { revisions, activate } = recordingActivate();
		const { controller, applyMode, locale } = setup(activate);

		controller.render(render());
		await settle();
		controller.render(render({ toolCall: toolCall({ args: { title: "second" } }), mode: "dark", locale: "zh" }));
		await settle();

		expect(revisions).toEqual(["1.0.0"]);
		expect(controller.getState()).toMatchObject({
			status: "ready",
			pluginId: "demo",
			toolCall: { args: { title: "second" } },
		});
		expect(applyMode.mock.calls).toEqual([["light"], ["dark"]]);
		expect(locale.get()).toBe("zh");
	});

	it("shows the view the plugin registered for the tool call's tool", async () => {
		const { controller } = setup();

		controller.render(render({ toolCall: toolCall({ toolName: "render_html" }) }));
		await settle();

		const state = controller.getState();
		expect(state.status).toBe("ready");
		expect(state.status === "ready" && state.toolCall.toolName).toBe("render_html");
	});

	it("tells native when the plugin has no view for the tool, once", async () => {
		const { controller, post } = setup();

		controller.render(render({ toolCall: toolCall({ toolName: "something_else" }) }));
		controller.render(render({ toolCall: toolCall({ toolName: "something_else" }) }));
		await settle();

		expect(controller.getState()).toEqual({ status: "failed" });
		expect(post.mock.calls).toEqual([
			[{ type: "failed", message: "Plugin demo did not register a view for something_else" }],
		]);
	});

	it("reports an activation failure once, however many renders wait on it", async () => {
		const { controller, post } = setup(async () => {
			throw new Error("remote exploded");
		});

		controller.render(render());
		await settle();
		controller.render(render({ mode: "dark" }));
		await settle();

		expect(post.mock.calls).toEqual([[{ type: "failed", message: "remote exploded" }]]);
		expect(controller.getState()).toEqual({ status: "failed" });
	});

	it("shows only the latest render when several arrive while the plugin is still loading", async () => {
		let finish: (value: ActivatedPlugin) => void = () => undefined;
		const loading = new Promise<ActivatedPlugin>((resolve) => {
			finish = resolve;
		});
		const { controller } = setup(() => loading);
		const seen: unknown[] = [];
		controller.subscribe(() => seen.push(controller.getState()));

		controller.render(render({ toolCall: toolCall({ status: "pending", args: { n: 1 } }) }));
		controller.render(render({ toolCall: toolCall({ status: "success", args: { n: 2 } }) }));
		finish(plugin("render_ui"));
		await settle();

		expect(seen).toHaveLength(1);
		expect(controller.getState()).toMatchObject({ status: "ready", toolCall: { status: "success", args: { n: 2 } } });
	});

	it("activates again for another plugin revision", async () => {
		const { revisions, activate } = recordingActivate();
		const { controller } = setup(activate);

		controller.render(render());
		controller.render(render({ view: bundle("1.1.0") }));
		await settle();

		expect(revisions).toEqual(["1.0.0", "1.1.0"]);
	});

	it("passes a failure found by the page itself on to native, once per message", () => {
		const { controller, post } = setup();

		controller.reportFailure("render crashed");
		controller.reportFailure("render crashed");

		expect(post.mock.calls).toEqual([[{ type: "failed", message: "render crashed" }]]);
	});
});
