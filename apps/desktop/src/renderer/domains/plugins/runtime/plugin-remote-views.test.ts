import type { PluginContext } from "@vetta-org/plugin-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerLivePluginContext } from "./plugin-live-contexts";
import {
	createRemoteViewSlotPublisher,
	runRemotePluginCall,
	startRemotePluginCallListener,
} from "./plugin-remote-views";

function pluginContext(storage: Partial<PluginContext["storage"]>): PluginContext {
	return { storage } as PluginContext;
}

const releases: Array<() => void> = [];
function activate(pluginId: string, activationId: string, storage: Partial<PluginContext["storage"]>) {
	const release = registerLivePluginContext(pluginId, activationId, pluginContext(storage));
	releases.push(release);
	return release;
}

const call = (method: "storage.list" | "storage.readFile" | "storage.writeFile", args: unknown[], pluginId = "p") =>
	runRemotePluginCall({ requestId: "r1", pluginId, method, args });

afterEach(() => {
	for (const release of releases.splice(0)) release();
	vi.unstubAllGlobals();
});

describe("runRemotePluginCall", () => {
	it("runs the three storage methods on the plugin's live context", async () => {
		const calls = { list: [] as unknown[][], readFile: [] as unknown[][], writeFile: [] as unknown[][] };
		const storage = {
			list: async (...args: unknown[]) => {
				calls.list.push(args);
				return ["drafts/a.json"];
			},
			readFile: async (...args: unknown[]) => {
				calls.readFile.push(args);
				return "{}";
			},
			writeFile: async (...args: unknown[]) => {
				calls.writeFile.push(args);
				return { revision: "2", changedPaths: ["a.json"] };
			},
		};
		activate("p", "act-1", storage);

		expect(await call("storage.list", ["drafts/"])).toEqual({ ok: true, value: ["drafts/a.json"] });
		expect(await call("storage.list", [])).toEqual({ ok: true, value: ["drafts/a.json"] });
		expect(await call("storage.readFile", ["a.json", "utf8"])).toEqual({ ok: true, value: "{}" });
		expect(await call("storage.writeFile", ["a.json", "{}", "utf8"])).toEqual({
			ok: true,
			value: { revision: "2", changedPaths: ["a.json"] },
		});
		// A phone's `list(undefined)` crosses JSON as `[null]`; that is the same as no prefix.
		expect(await call("storage.list", [null])).toEqual({ ok: true, value: ["drafts/a.json"] });
		expect(calls.list).toEqual([["drafts/"], [undefined], [undefined]]);
		expect(calls.readFile).toEqual([["a.json", "utf8"]]);
		expect(calls.writeFile).toEqual([["a.json", "{}", "utf8"]]);
	});

	it("reports a plugin without a live activation as inactive so the phone retries", async () => {
		expect(await call("storage.list", [])).toMatchObject({ ok: false, code: "inactive" });
		const release = activate("p", "act-1", { list: async () => [] });
		release();
		expect(await call("storage.list", [])).toMatchObject({ ok: false, code: "inactive" });
	});

	it("keeps a newer activation when the older one is released after it", async () => {
		const releaseOld = activate("p", "act-1", { list: async () => ["old"] });
		activate("p", "act-2", { list: async () => ["new"] });
		releaseOld();
		expect(await call("storage.list", [])).toEqual({ ok: true, value: ["new"] });
	});

	it("brings back what the context threw, such as a missing permission", async () => {
		activate("p", "act-1", {
			readFile: async () => {
				throw new Error("Plugin permission denied: storage.read");
			},
		});
		expect(await call("storage.readFile", ["a.json", "utf8"])).toEqual({
			ok: false,
			code: "failed",
			message: "Plugin permission denied: storage.read",
		});
	});

	it("rejects arguments of the wrong shape without touching storage", async () => {
		const touched: string[] = [];
		const storage = {
			list: async () => {
				touched.push("list");
				return [];
			},
			readFile: async () => {
				touched.push("readFile");
				return "";
			},
			writeFile: async () => {
				touched.push("writeFile");
				return { revision: "1", changedPaths: [] };
			},
		};
		activate("p", "act-1", storage);
		for (const [method, args] of [
			["storage.list", [5]],
			["storage.readFile", ["a.json"]],
			["storage.readFile", ["a.json", "latin1"]],
			["storage.writeFile", ["a.json", 3, "utf8"]],
			["storage.writeFile", ["a.json", "x"]],
		] as const) {
			expect(await call(method, [...args])).toMatchObject({ ok: false, code: "failed" });
		}
		expect(touched).toEqual([]);
	});
});

describe("startRemotePluginCallListener", () => {
	it("answers each relayed request with the outcome of running it", async () => {
		let handler: ((request: Parameters<typeof runRemotePluginCall>[0]) => void) | undefined;
		let unsubscribed = 0;
		const unsubscribe = () => {
			unsubscribed += 1;
		};
		const responses: unknown[][] = [];
		const respondRemoteCall = async (...args: unknown[]) => {
			responses.push(args);
		};
		vi.stubGlobal("window", {
			vetta: {
				plugins: {
					onRemoteCall: (listener: typeof handler) => {
						handler = listener;
						return unsubscribe;
					},
					respondRemoteCall,
				},
			},
		});
		activate("p", "act-1", { list: async () => ["a"] });

		const stop = startRemotePluginCallListener();
		handler?.({ requestId: "r9", pluginId: "p", method: "storage.list", args: [] });
		await vi.waitFor(() => expect(responses).toEqual([["r9", { ok: true, value: ["a"] }]]));
		stop();
		expect(unsubscribed).toBe(1);
	});
});

describe("createRemoteViewSlotPublisher", () => {
	it("sends only the tool and plugin of each slot, and only when the list changed", () => {
		const published: unknown[] = [];
		const setRemoteViewSlots = async (slots: unknown) => {
			published.push(slots);
		};
		vi.stubGlobal("window", { vetta: { plugins: { setRemoteViewSlots } } });
		const publish = createRemoteViewSlotPublisher();
		const slot = { toolName: "render_ui", pluginId: "gen-ui", slotId: "gen-ui:s", component: () => null };

		publish([slot]);
		const rebuilt = { ...slot, component: () => null };
		publish([rebuilt]);
		expect(published).toEqual([[{ toolName: "render_ui", pluginId: "gen-ui" }]]);

		// Phones show every plugin view on its own, so a foldable one stays an ordinary tool row there.
		publish([slot, { ...slot, toolName: "log_step", foldable: true }]);
		expect(published).toHaveLength(1);

		publish([]);
		expect(published).toEqual([[{ toolName: "render_ui", pluginId: "gen-ui" }], []]);
	});
});
