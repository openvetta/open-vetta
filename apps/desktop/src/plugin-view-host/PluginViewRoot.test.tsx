// @vitest-environment jsdom

import { useTranslation } from "@vetta-org/plugin-sdk";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocaleStore } from "./locale-store";
import type { NativeBridge } from "./native-bridge";
import type { ActivatedPlugin } from "./plugin-activation";
import { PluginViewRoot } from "./PluginViewRoot";
import { installSdkHostBridge } from "./sdk-host-bridge";
import type { RemotePluginBundle, RenderMessage } from "./protocol";
import { createViewController } from "./view-controller";

const bundle: RemotePluginBundle = {
	id: "demo",
	version: "1.0.0",
	revision: "1.0.0",
	remoteName: "demo",
	expose: "./plugin",
	entry: "dist/mf-manifest.json",
	styles: [],
	locales: {},
	defaultLocale: "en",
	permissions: [],
};

const renderMessage = (args: Record<string, unknown> = {}, toolName = "render_ui"): RenderMessage => ({
	type: "render",
	view: bundle,
	toolCall: { toolCallId: "c1", toolName, args, status: "success" },
	locale: "en",
	mode: "light",
});

let observers: Array<{ callback: () => void; target: Element | null }> = [];
let contentHeight = 120.4;

beforeEach(() => {
	observers = [];
	contentHeight = 120.4;
	vi.stubGlobal(
		"ResizeObserver",
		class {
			target: Element | null = null;
			constructor(private readonly callback: () => void) {}
			observe(target: Element) {
				this.target = target;
				observers.push({ callback: this.callback, target });
			}
			disconnect() {
				observers = observers.filter((observer) => observer.target !== this.target);
			}
		},
	);
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
		() => ({ height: contentHeight, width: 300, top: 0, left: 0, right: 300, bottom: contentHeight, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect,
	);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function mount(Slot: ActivatedPlugin["toolCallSlots"][number]["component"], catalog: Record<string, string> = {}) {
	const posted: unknown[] = [];
	const post = (message: unknown) => {
		posted.push(message);
	};
	const heights: number[] = [];
	const locale = createLocaleStore("en");
	const bridge = { post } as unknown as NativeBridge;
	installSdkHostBridge({ locale, bridge });
	const controller = createViewController({
		bridge,
		locale,
		applyMode: () => undefined,
		activate: async () => ({
			toolCallSlots: [{ id: "slot", toolName: "render_ui", component: Slot }],
			i18n: { locales: { en: catalog }, defaultLocale: "en" },
		}),
	});
	render(<PluginViewRoot controller={controller} onHeight={(height) => heights.push(height)} />);
	return { controller, posted, heights, locale };
}

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe("PluginViewRoot", () => {
	it("draws nothing until the plugin's view is ready, then draws it with the tool call's props", async () => {
		const { controller } = mount(({ toolCall }) => <p>title: {String(toolCall.args.title)}</p>);
		expect(screen.queryByText(/title:/u)).toBeNull();

		controller.render(renderMessage({ title: "First" }));
		await flush();
		expect(screen.getByText("title: First")).toBeTruthy();

		controller.render(renderMessage({ title: "Second" }));
		await flush();
		expect(screen.getByText("title: Second")).toBeTruthy();
	});

	it("keeps the view inside its plugin root so the plugin's scoped styles apply", async () => {
		const { controller } = mount(() => <p>hello</p>);

		controller.render(renderMessage());
		await flush();

		expect(screen.getByText("hello").closest('[data-vetta-plugin-root="demo"]')).not.toBeNull();
	});

	it("gives the view its own catalogs and follows the language native sends", async () => {
		function Greeting() {
			const { t, locale } = useTranslation();
			return <p>{`${locale}:${t("hello")}`}</p>;
		}
		const { controller } = mount(Greeting, { hello: "Hello" });

		controller.render(renderMessage());
		await flush();
		expect(screen.getByText("en:Hello")).toBeTruthy();

		controller.render({ ...renderMessage(), locale: "zh" });
		await flush();
		expect(screen.getByText("zh:Hello")).toBeTruthy();
	});

	it("reports the content height in whole CSS pixels, and again when it changes", async () => {
		const { controller, heights } = mount(() => <p>content</p>);
		controller.render(renderMessage());
		await flush();
		expect(heights).toEqual([121]);

		contentHeight = 340;
		act(() => observers.forEach((observer) => observer.callback()));
		act(() => observers.forEach((observer) => observer.callback()));

		expect(heights).toEqual([121, 340]);
	});

	it("tells native the view failed when the plugin component throws, and stops drawing it", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
		const { controller, posted } = mount(() => {
			throw new Error("chart exploded");
		});

		controller.render(renderMessage());
		await flush();

		expect(posted).toEqual([{ type: "failed", message: "chart exploded" }]);
		expect(document.body.textContent).toBe("");
		error.mockRestore();
	});
});
