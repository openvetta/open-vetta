import type { InstalledPlugin } from "@preload/api";
import type { PluginContext } from "@vetta-org/plugin-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const activations = vi.hoisted(() => [] as string[]);

vi.mock("./plugin-agent-context", () => ({ clearAgentToolLabelsForPlugin: vi.fn() }));
vi.mock("./plugin-context", () => ({
	createPluginContext: ({ activationId }: { activationId: string }) => {
		activations.push(activationId);
		return {} as PluginContext;
	},
}));
vi.mock("./plugin-host-apis", () => ({ createPluginSecretsApi: () => ({}) }));
vi.mock("./plugin-module-loader", () => ({ loadPluginDefinition: async () => ({ activate: async () => undefined }) }));
vi.mock("./plugin-renderer-capability-host", () => ({
	pluginRendererCapabilityHost: { bindSession: vi.fn(), closeSession: vi.fn() },
}));
vi.mock("./plugin-runtime-log", () => ({ logPluginRuntimeInfo: vi.fn(), logPluginRuntimeError: vi.fn() }));
vi.mock("./plugin-style-loader", () => ({ loadPluginStyles: () => ({ dispose: vi.fn() }) }));

import { disposePlugins } from "./plugin-disposal";
import { pluginHandlerGenerationKey } from "./plugin-handler-generation-key";
import { getPluginHostBridgeRuntimeState } from "./plugin-host-bridge-runtime-state";
import { loadPlugin } from "./plugin-loader";

type Release = { kind: "tool" | "hook"; pluginId: string; handlerId: string; activationId?: string };

const releaseListeners = new Set<(event: Release) => void>();
const closedSessions: string[] = [];
let openedSessions = 0;

function installed(grantedPermissions: string[] = ["fs.read", "agent.command.run"]): InstalledPlugin {
	return {
		id: "demo",
		name: "Demo",
		activeVersion: "1.0.0",
		source: "archive",
		trustLevel: "community",
		permissions: grantedPermissions,
		grantedPermissions,
		defaultLocale: "zh",
		locales: {},
	} as unknown as InstalledPlugin;
}

async function activate(plugin = installed()) {
	const loaded = await loadPlugin(plugin, () => undefined);
	return { loaded, activationId: activations.at(-1) as string };
}

/** The running Turn still leases these handlers, so main has not released them. */
function holdHandlers(activationId: string): { releaseTool: () => void; releaseHook: () => void } {
	const state = getPluginHostBridgeRuntimeState();
	const entry = { pluginId: "demo", contributionId: "c", handler: vi.fn(), api: {} as never, activationId };
	state.agentToolHandlers.set(pluginHandlerGenerationKey("demo", "install", activationId), entry);
	state.agentHookHandlers.set(pluginHandlerGenerationKey("demo", "guard", activationId), entry);
	const release = (kind: Release["kind"], handlerId: string) => () => {
		for (const listener of [...releaseListeners]) listener({ kind, pluginId: "demo", handlerId, activationId });
	};
	return { releaseTool: release("tool", "install"), releaseHook: release("hook", "guard") };
}

beforeEach(async () => {
	await disposePlugins([], [], "test-reset");
	releaseListeners.clear();
	closedSessions.length = 0;
	openedSessions = 0;
	const state = getPluginHostBridgeRuntimeState();
	state.agentToolHandlers.clear();
	state.agentHookHandlers.clear();
	vi.stubGlobal("window", {
		vetta: {
			plugins: {
				beginAgentContributionsLoad: async () => undefined,
				commitAgentContributionsLoad: async () => undefined,
				clearAgentContributions: async () => undefined,
				onAgentHandlerReleased: (listener: (event: Release) => void) => {
					releaseListeners.add(listener);
					return () => releaseListeners.delete(listener);
				},
				internalCapabilities: {
					openSession: async () => `session-${++openedSessions}`,
					closeSession: async (sessionId: string) => closedSessions.push(sessionId),
				},
			},
		},
	});
});

describe("capability session of a reloaded plugin", () => {
	it("stays open until the running Turn releases its last handler", async () => {
		const old = await activate();
		const turn = holdHandlers(old.activationId);
		const next = await activate();

		await disposePlugins([old.loaded], [next.loaded], "snapshot-replaced");
		expect(closedSessions).toEqual([]);

		turn.releaseTool();
		expect(closedSessions).toEqual([]);
		turn.releaseHook();
		await vi.waitFor(() => expect(closedSessions).toEqual(["session-1"]));
		expect(releaseListeners.size).toBe(0);
	});

	it("closes right away when no Turn uses the old handlers", async () => {
		const old = await activate();
		const next = await activate();
		await disposePlugins([old.loaded], [next.loaded], "snapshot-replaced");
		expect(closedSessions).toEqual(["session-1"]);
	});

	it("closes right away when the plugin is disabled or uninstalled", async () => {
		const old = await activate();
		holdHandlers(old.activationId);
		await disposePlugins([old.loaded], [], "snapshot-replaced");
		expect(closedSessions).toEqual(["session-1"]);
	});

	it("closes right away when the reload took a permission away", async () => {
		const old = await activate();
		holdHandlers(old.activationId);
		const next = await activate(installed(["fs.read"]));
		await disposePlugins([old.loaded], [next.loaded], "snapshot-replaced");
		expect(closedSessions).toEqual(["session-1"]);
	});

	it.each([
		["the plugin is disabled", undefined],
		["a permission is revoked", ["fs.read"]],
	])("closes a session it already kept once %s", async (_label, permissions) => {
		const old = await activate();
		holdHandlers(old.activationId);
		const next = await activate();
		await disposePlugins([old.loaded], [next.loaded], "snapshot-replaced");
		expect(closedSessions).toEqual([]);

		const current = permissions ? [(await activate(installed(permissions))).loaded] : [];
		await disposePlugins([next.loaded], current, "snapshot-replaced");
		expect(closedSessions.sort()).toEqual(["session-1", "session-2"]);
	});
});
