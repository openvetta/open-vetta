import { describe, expect, it } from "vitest";
import { pluginFileUrl } from "./plugin-url";

const plugin = { id: "vetta-generative-ui", revision: "0.1.1" };

describe("pluginFileUrl", () => {
	it("lays plugin files out under /plugins/<id>/<revision>/ on the page's own origin", () => {
		expect(pluginFileUrl(plugin, "dist/mf-manifest.json", "vetta-view://app/host/h1/index.html")).toBe(
			"vetta-view://app/plugins/vetta-generative-ui/0.1.1/dist/mf-manifest.json",
		);
		expect(pluginFileUrl(plugin, "locales/en.json", "https://vetta-view.local/host/h1/index.html")).toBe(
			"https://vetta-view.local/plugins/vetta-generative-ui/0.1.1/locales/en.json",
		);
	});

	it("escapes each segment so an odd revision or file name cannot change the path", () => {
		const url = pluginFileUrl(
			{ id: "p", revision: "1.0.0+dev 7/x" },
			"a b/c?.css",
			"https://vetta-view.local/host/h/index.html",
		);

		expect(url).toBe("https://vetta-view.local/plugins/p/1.0.0%2Bdev%207%2Fx/a%20b/c%3F.css");
	});

	it("refuses a path that climbs out of the plugin directory", () => {
		expect(() =>
			pluginFileUrl(plugin, "../other/dist/mf-manifest.json", "https://vetta-view.local/host/h/index.html"),
		).toThrow("leaves the plugin directory");
	});

	it("reads ./dist/x like dist/x", () => {
		expect(pluginFileUrl(plugin, "./dist/x.js", "https://vetta-view.local/host/h/index.html")).toBe(
			"https://vetta-view.local/plugins/vetta-generative-ui/0.1.1/dist/x.js",
		);
	});
});
