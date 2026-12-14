import type { InstalledPlugin } from "@preload/api";
import type { PluginDefinition } from "@vetta-org/plugin-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

interface StubRemote {
	name: string;
	entry: string;
}

const mocks = vi.hoisted(() => ({
	// Mirrors what the real federation host ends up holding, so the tests read the
	// registered state instead of how many times registration was requested.
	remotes: [] as StubRemote[],
	loadRemote: vi.fn(),
}));

vi.mock("@module-federation/enhanced/runtime", () => ({
	createInstance: () => ({
		registerRemotes: (remotes: StubRemote[], options?: { force?: boolean }) => {
			for (const remote of remotes) {
				const index = mocks.remotes.findIndex((item) => item.name === remote.name);
				if (index === -1) mocks.remotes.push(remote);
				else if (options?.force) mocks.remotes[index] = remote;
			}
		},
		loadRemote: mocks.loadRemote,
	}),
}));
vi.mock("./plugin-shared-modules", () => ({ createPluginRuntimeShared: () => ({}) }));

import { loadPluginDefinition } from "./plugin-module-loader";

function stubFetchableEntry(): void {
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue(
			new Response("{}", {
				status: 200,
				headers: { "content-type": "application/json" },
			}),
		),
	);
}

function installedPlugin(id: string, remoteName: string, entryUrl: string): InstalledPlugin {
	return {
		id,
		entryUrl,
		moduleFederation: { remoteName, expose: "./plugin" },
	} as unknown as InstalledPlugin;
}

afterEach(() => {
	mocks.remotes.length = 0;
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("loadPluginDefinition", () => {
	it("loads every plugin through its Module Federation remote", async () => {
		const activate = vi.fn<PluginDefinition["activate"]>();
		mocks.loadRemote.mockResolvedValue({ default: { activate } });
		const fetchMock = vi.fn().mockResolvedValue(
			new Response("{}", {
				status: 200,
				headers: { "content-type": "application/json" },
			}),
		);
		vi.stubGlobal("fetch", fetchMock);
		const plugin = installedPlugin(
			"single-loader",
			"single_loader",
			"vetta-plugin://single-loader/dist/mf-manifest.json?v=1",
		);

		const definition = await loadPluginDefinition(plugin);

		expect(fetchMock).toHaveBeenCalledWith(plugin.entryUrl, { cache: "no-store" });
		expect(mocks.remotes).toEqual([{ name: "single_loader", entry: plugin.entryUrl }]);
		expect(mocks.loadRemote).toHaveBeenCalledWith("single_loader/plugin", { from: "runtime" });
		expect(definition.activate).toBe(activate);
	});

	it("replaces an already loaded remote only when its entry changed", async () => {
		stubFetchableEntry();
		mocks.loadRemote.mockResolvedValue({ default: { activate: vi.fn() } });
		const first = installedPlugin(
			"reload-once",
			"reload_once",
			"vetta-plugin://reload-once/dist/mf-manifest.json?v=1",
		);

		await loadPluginDefinition(first);
		await loadPluginDefinition(first);
		expect(mocks.remotes).toEqual([{ name: "reload_once", entry: first.entryUrl }]);

		const next = installedPlugin(
			"reload-once",
			"reload_once",
			"vetta-plugin://reload-once/dist/mf-manifest.json?v=2",
		);
		await loadPluginDefinition(next);

		expect(mocks.remotes).toEqual([{ name: "reload_once", entry: next.entryUrl }]);
	});

	it("activates a theme pack that ships no code without fetching anything", async () => {
		vi.stubGlobal("fetch", () => Promise.reject(new Error("a theme pack has nothing to fetch")));
		const themePack = {
			...installedPlugin("theme-pack", "theme_pack", ""),
			entryUrl: undefined,
			moduleFederation: undefined,
		};

		const definition = await loadPluginDefinition(themePack);

		expect(definition.activate).toBeTypeOf("function");
		expect(mocks.remotes).toEqual([]);
	});
});
