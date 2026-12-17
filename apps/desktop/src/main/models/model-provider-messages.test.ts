import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	providers: {} as Record<string, { baseUrl?: string; apiKey?: string }>,
	fetch: vi.fn(),
	readFile: vi.fn(),
}));

vi.mock("electron", () => ({
	app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" },
	net: { fetch: mocks.fetch },
}));
vi.mock("node:fs/promises", () => ({ readFile: mocks.readFile }));
vi.mock("../config/desktop-config-store.js", () => ({ readConfigSync: () => ({ language: "en" }) }));
vi.mock("@vetta/runtime-node/host", () => ({
	resolveNodeConfigurationHeaders: () => ({}),
	resolveNodeConfigurationValue: (value: string) => value,
}));
vi.mock("./model-settings-host.js", () => ({
	getDesktopModelSettingsService: () => ({ getConfig: async () => ({ providers: mocks.providers }) }),
}));
vi.mock("./model-settings-service.js", () => ({ getModelsConfigPath: () => "/tmp/models.json" }));
vi.mock("./presets/models-dev.js", () => ({ getCachedModelsDevCatalog: async () => ({}) }));

import { applyLanguagePreference, initAppLanguage } from "../i18n/index.js";
import { fetchProviderModels } from "./fetch-models.js";
import { probeModelProvider } from "./probe.js";

const HAN = /[\u4e00-\u9fff]/;

describe("model provider errors follow the app language", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.providers = { proxy: { baseUrl: "http://localhost:3456" } };
		mocks.readFile.mockImplementation(async () => JSON.stringify({ providers: mocks.providers }));
		initAppLanguage();
		applyLanguagePreference("en");
	});

	it("reports an HTTP error from the models endpoint in English", async () => {
		mocks.fetch.mockResolvedValue({ ok: false, status: 403, statusText: "Forbidden" });

		const result = await fetchProviderModels("proxy");

		expect(result).toEqual({ models: [], error: "The API returned 403 Forbidden" });
	});

	it("reports an unknown provider, a missing baseUrl, a bad baseUrl and a failed fetch in English", async () => {
		mocks.providers = { nourl: {}, broken: { baseUrl: "not a url" } };
		mocks.fetch.mockRejectedValue(new Error("connect ECONNREFUSED"));
		mocks.providers.reach = { baseUrl: "http://localhost:1" };

		const errors = [
			(await fetchProviderModels("ghost")).error,
			(await fetchProviderModels("nourl")).error,
			(await fetchProviderModels("broken")).error,
			(await fetchProviderModels("reach")).error,
		];

		expect(errors).toEqual([
			'provider "ghost" is not in the local models.json',
			'provider "nourl" has no baseUrl',
			"Could not parse baseUrl: not a url",
			"Fetch failed: connect ECONNREFUSED",
		]);
		expect(errors.filter((error) => HAN.test(error ?? ""))).toEqual([]);
	});

	it("explains an empty model list in English", async () => {
		mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });

		expect((await fetchProviderModels("proxy")).error).toBe("The API did not return a recognizable model list");
	});

	it("probes a provider and keeps redacting addresses, in English", async () => {
		mocks.fetch.mockResolvedValueOnce({ ok: true });
		const reachable = await probeModelProvider({ provider: "proxy", model: "m" });
		expect(reachable).toEqual({ ok: true, message: "provider is reachable (local)" });

		mocks.fetch.mockRejectedValueOnce(new Error("connect ECONNREFUSED 10.0.0.5:3456 at http://localhost:3456"));
		const unreachable = await probeModelProvider({ provider: "proxy", model: "m" });
		expect(unreachable).toEqual({
			ok: false,
			error: "provider is unreachable: connect ECONNREFUSED target address at target address",
		});
		expect(await probeModelProvider({ provider: "ghost", model: "m" })).toEqual({
			ok: false,
			error: 'provider "ghost" is not in the local models.json',
		});
	});

	it("keeps the Chinese text when the language is Chinese", async () => {
		applyLanguagePreference("zh");
		mocks.fetch.mockResolvedValue({ ok: false, status: 403, statusText: "Forbidden" });

		expect((await fetchProviderModels("proxy")).error).toBe("接口返回 403 Forbidden");
	});
});
