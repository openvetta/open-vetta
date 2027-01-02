import { describe, expect, it } from "vitest";
import { findByModelKey, modelKeySplits, splitModelKey } from "../src/index.js";

const URL_NAME = "https://api.example.com/";

describe("model keys", () => {
	it("splits a plain key at its only slash and rejects malformed keys", () => {
		expect(modelKeySplits("openai/gpt-5")).toEqual([{ provider: "openai", modelId: "gpt-5" }]);
		for (const key of ["", "gpt-5", "/gpt-5", "openai/"]) expect(modelKeySplits(key)).toEqual([]);
	});

	it("finds a model whose provider is named after a URL", () => {
		const find = (provider: string, modelId: string) =>
			provider === URL_NAME && modelId === "org/model" ? "found" : undefined;
		expect(findByModelKey(`${URL_NAME}/org/model`, find)).toBe("found");
		expect(findByModelKey(`${URL_NAME}/other`, find)).toBeUndefined();
	});

	it("splits against the configured providers, whether or not they list models", () => {
		const key = `${URL_NAME}/org/model`;
		const expected = { provider: URL_NAME, modelId: "org/model" };
		expect(splitModelKey(key, { [URL_NAME]: { models: [{ id: "org/model" }] } })).toEqual(expected);
		expect(splitModelKey(key, { [URL_NAME]: {} })).toEqual(expected);
		expect(splitModelKey(key, { [URL_NAME]: { models: [{ id: "other" }] } })).toEqual(expected);
	});

	it("prefers the provider that lists the model when names overlap", () => {
		const providers = { a: { models: [{ id: "x" }] }, "a/b": { models: [{ id: "c" }] } };
		expect(splitModelKey("a/b/c", providers)).toEqual({ provider: "a/b", modelId: "c" });
		expect(splitModelKey("a/b/c", { ...providers, a: { models: [{ id: "b/c" }] } })?.provider).toBe("a");
	});

	it("falls back to the first slash when nothing configured matches", () => {
		const expected = { provider: "gone", modelId: "org/model" };
		expect(splitModelKey("gone/org/model", {})).toEqual(expected);
		expect(splitModelKey("gone/org/model", null)).toEqual(expected);
		expect(splitModelKey("constructor/model", {})).toEqual({ provider: "constructor", modelId: "model" });
	});
});
