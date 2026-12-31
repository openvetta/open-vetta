import { describe, expect, it } from "vitest";
import { parsePluginManifest } from "../src/manifest.js";

const baseManifest = {
	id: "categories-test",
	name: "Categories test",
	version: "1.0.0",
	pluginApiVersion: "^2.0.0",
	entry: "dist/index.js",
	moduleFederation: { remoteName: "categories_test", expose: "./plugin" },
};

describe("plugin manifest categories", () => {
	it("keeps names it cannot know, because the community index decides which exist", () => {
		expect(parsePluginManifest({ ...baseManifest, categories: [" Design ", "Added Later"] }).categories).toEqual([
			"Design",
			"Added Later",
		]);
		expect(parsePluginManifest(baseManifest).categories).toBeUndefined();
	});

	it("rejects a value that is not a list of names", () => {
		expect(() => parsePluginManifest({ ...baseManifest, categories: "Design" })).toThrow();
		expect(() => parsePluginManifest({ ...baseManifest, categories: [" "] })).toThrow();
	});
});
