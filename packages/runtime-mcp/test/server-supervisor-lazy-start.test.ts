import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { describe, expect, it, vi } from "vitest";
import {
	createMcpRuntimeToolSynchronizer,
	createMcpServerRuntimeToolSource,
	type McpRuntimeToolRegistry,
	type McpServerConfig,
	McpTaskExecutionCoordinator,
	type McpTaskExecutionSnapshot,
	McpToolCatalogChangedError,
} from "../src/index.js";
import {
	createSupervisor,
	FakeClientFactory,
	http,
	MemoryCatalogCache,
	MutableConfigSource,
	stdio,
	toolNamed,
} from "./support/supervisor-fixtures.js";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("McpServerSupervisor lazy start", () => {
	it("publishes a fresh cached stdio server as idle without starting its process", async () => {
		const { clients, cache, supervisor } = setup({ docs: stdio("docs") });
		cache.seed("docs", stdio("docs"), { tools: [toolNamed("search"), toolNamed("fetch")] });

		await supervisor.initialize();

		expect(clients.clients).toEqual([]);
		const binding = supervisor.getServerBinding("docs");
		expect(binding?.view).toMatchObject({
			status: "idle",
			tools: [{ name: "search" }, { name: "fetch" }],
			resources: [{ name: "docs" }],
		});
		expect(binding?.client?.isClientInitialized()).toBe(false);
		expect(binding?.client?.getPid()).toBeUndefined();
		expect(supervisor.getReadyServerBindings().map((entry) => entry.view.name)).toEqual(["docs"]);
		expect(supervisor.getStats()).toMatchObject({ totalServers: 1, readyServers: 0, idleServers: 1, totalTools: 2 });
	});

	it("starts the process once on the first call even when calls are concurrent", async () => {
		const { clients, cache, supervisor } = setup({ docs: stdio("docs") });
		cache.seed("docs", stdio("docs"), {
			tools: [toolNamed("tool-docs")],
			savedAt: Date.now() - DAY_MS,
		});
		await supervisor.initialize();
		const binding = supervisor.getServerBinding("docs");
		const client = binding?.client;
		if (!client) throw new Error("Missing idle client");
		const generation = binding.view.generation;

		const results = await Promise.all([client.callTool("tool-docs"), client.callTool("tool-docs")]);
		await client.callTool("tool-docs");

		expect(results).toEqual([
			{ content: [{ type: "text", text: "docs:tool-docs" }] },
			{ content: [{ type: "text", text: "docs:tool-docs" }] },
		]);
		expect(clients.created("docs")).toHaveLength(1);
		expect(clients.created("docs")[0]?.calls).toEqual(["tool-docs", "tool-docs", "tool-docs"]);
		const after = supervisor.getServerBinding("docs");
		expect(after?.client).toBe(client);
		expect(after?.view).toMatchObject({ status: "ready", generation, pid: 123, serverInfo: { name: "docs" } });
		expect(after?.view.startedAt).toBeTypeOf("number");
		expect(client.getPid()).toBe(123);
		expect(supervisor.getStats()).toMatchObject({ readyServers: 1, idleServers: 0 });
		expect(cache.writes).toHaveLength(1);
		expect(cache.writes[0]?.catalog.savedAt).toBeGreaterThan(Date.now() - DAY_MS);
	});

	it("starts stdio servers without a usable cached catalog and caches them afterwards", async () => {
		const staleSaved = Date.now() - 8 * DAY_MS;
		const { clients, cache, supervisor } = setup({
			fresh: stdio("fresh"),
			stale: stdio("stale"),
			missing: stdio("missing"),
			remote: http("remote"),
		});
		cache.seed("fresh", stdio("fresh"));
		cache.seed("stale", stdio("stale"), { savedAt: staleSaved });
		cache.seed("remote", http("remote"));

		await supervisor.initialize();

		expect(clients.clients.map((client) => client.name).sort()).toEqual(["missing", "remote", "stale"]);
		expect(supervisor.getServerBinding("fresh")?.view.status).toBe("idle");
		expect(supervisor.getServerBinding("stale")?.view.status).toBe("ready");
		expect(supervisor.getServerBinding("missing")?.view.status).toBe("ready");
		expect(supervisor.getServerBinding("remote")?.view.status).toBe("ready");
		expect(cache.writes.map(({ name }) => name).sort()).toEqual(["missing", "stale"]);
		expect(cache.writes.find(({ name }) => name === "stale")?.catalog.savedAt).toBeGreaterThan(staleSaved);
	});

	it("starts a cached server when its config no longer matches the cached one", async () => {
		const { clients, cache, supervisor } = setup({ docs: { command: "docs", args: ["--v2"] } });
		cache.seed("docs", { command: "docs", args: ["--v1"] });

		await supervisor.initialize();

		expect(clients.created("docs")).toHaveLength(1);
		expect(supervisor.getServerBinding("docs")?.view.status).toBe("ready");
	});

	it("falls back to an eager start when the cache cannot be read and survives write failures", async () => {
		const logs: string[] = [];
		const { clients, cache, supervisor } = setup({ docs: stdio("docs") }, { onDiagnostic: (m) => logs.push(m) });
		cache.readError = new Error("disk gone");
		cache.writeError = new Error("read-only");

		await supervisor.initialize();

		expect(clients.created("docs")).toHaveLength(1);
		expect(supervisor.getServerBinding("docs")?.view.status).toBe("ready");
		await vi.waitFor(() => expect(logs.some((line) => line.includes("Failed to write cached catalog"))).toBe(true));
		expect(logs.some((line) => line.includes("Failed to read cached catalog for docs: disk gone"))).toBe(true);
	});

	it("does not cache a catalog whose discovery failed", async () => {
		const { clients, cache, supervisor } = setup({ docs: stdio("docs") });
		clients.toolListErrors.add("docs");

		await supervisor.initialize();

		expect(supervisor.getServerBinding("docs")?.view.status).toBe("ready");
		expect(cache.writes).toEqual([]);
	});

	it("always starts eagerly on restart and enable, then caches the result", async () => {
		const { clients, cache, supervisor } = setup({ docs: stdio("docs") });
		cache.seed("docs", stdio("docs"));
		await supervisor.initialize();
		expect(clients.clients).toEqual([]);

		await supervisor.restartServer("docs", stdio("docs"));
		expect(clients.created("docs")).toHaveLength(1);
		expect(supervisor.getServerBinding("docs")?.view.status).toBe("ready");

		await supervisor.disableServer("docs");
		await supervisor.enableServer("docs");
		expect(clients.created("docs")).toHaveLength(2);
		expect(supervisor.getServerBinding("docs")?.view.status).toBe("ready");
		expect(cache.writes.length).toBeGreaterThanOrEqual(2);
		await supervisor.shutdown();
	});

	it("treats an idle candidate as a successful reconcile without starting it", async () => {
		const { source, clients, cache, supervisor } = setup({ docs: stdio("docs-v1") });
		await supervisor.initialize();
		const before = supervisor.getServerBinding("docs");
		const v2 = stdio("docs-v2");
		cache.seed("docs", v2);
		cache.seed("added", stdio("added"));

		source.servers = { docs: v2, added: stdio("added") };
		source.signature = "files-v2";
		expect(await supervisor.reloadIfChanged()).toBe(true);

		expect(clients.created("docs")).toHaveLength(1);
		expect(clients.created("added")).toEqual([]);
		expect(supervisor.getServerBinding("docs")?.view.status).toBe("idle");
		expect(supervisor.getServerBinding("docs")?.view.generation).toBeGreaterThan(before?.view.generation ?? 0);
		expect(supervisor.getServerBinding("added")?.view.status).toBe("idle");
		expect(before && clients.created("docs")[0]?.closed).toBe(true);
		await supervisor.shutdown();
	});

	it("rejects calls to tools that changed or disappeared and keeps unchanged ones working", async () => {
		const { clients, cache, supervisor } = setup({ docs: stdio("docs") });
		cache.seed("docs", stdio("docs"), {
			tools: [toolNamed("same"), toolNamed("changed", { a: {} }), toolNamed("gone")],
		});
		clients.liveTools.set("docs", [toolNamed("same"), toolNamed("changed", { b: {} }), toolNamed("added")]);
		await supervisor.initialize();
		const client = supervisor.getServerBinding("docs")?.client;
		if (!client) throw new Error("Missing idle client");

		await expect(client.callTool("same")).resolves.toMatchObject({ content: [{ text: "docs:same" }] });
		const changed = await client.callTool("changed").catch((error: unknown) => error);
		expect(changed).toBeInstanceOf(McpToolCatalogChangedError);
		expect((changed as Error).message).toContain("changed since it was listed");
		expect((changed as Error).message).toContain('"b":{}');
		await expect(client.callTool("changed")).resolves.toMatchObject({ content: [{ text: "docs:changed" }] });
		await expect(client.callTool("gone")).rejects.toBeInstanceOf(McpToolCatalogChangedError);
		await expect(client.callTool("gone")).rejects.toBeInstanceOf(McpToolCatalogChangedError);

		expect(clients.created("docs")[0]?.calls).toEqual(["same", "changed"]);
		expect(supervisor.getServerBinding("docs")?.view.tools.map((tool) => tool.name)).toEqual([
			"same",
			"changed",
			"added",
		]);
		expect(cache.writes.at(-1)?.catalog.tools.map((tool) => tool.name)).toEqual(["same", "changed", "added"]);
	});

	it("fails the call and leaves the ready set when the process cannot start, then retries on the next call", async () => {
		const clients = new FakeClientFactory();
		clients.initializeErrors.set("docs", new Error("spawn failed"));
		const { cache, supervisor } = setup({ docs: stdio("docs") }, {}, clients);
		cache.seed("docs", stdio("docs"));
		await supervisor.initialize();
		const client = supervisor.getServerBinding("docs")?.client;
		if (!client) throw new Error("Missing idle client");

		await expect(client.callTool("tool-docs")).rejects.toThrow("spawn failed");

		expect(supervisor.getServerBinding("docs")?.view).toMatchObject({ status: "error", error: "spawn failed" });
		expect(supervisor.getReadyServerBindings()).toEqual([]);
		expect(clients.created("docs")[0]?.closed).toBe(true);

		clients.initializeErrors.delete("docs");
		await expect(client.callTool("tool-docs")).resolves.toMatchObject({ content: [{ text: "docs:tool-docs" }] });
		expect(supervisor.getServerBinding("docs")?.view.status).toBe("ready");
	});

	it("never starts an idle server on shutdown and closes an activated one", async () => {
		const { clients, cache, supervisor } = setup({ idle: stdio("idle"), used: stdio("used") });
		cache.seed("idle", stdio("idle"));
		cache.seed("used", stdio("used"));
		await supervisor.initialize();
		await supervisor.getServerBinding("used")?.client?.callTool("tool-used");

		await supervisor.shutdown();

		expect(clients.created("idle")).toEqual([]);
		expect(clients.created("used").map((client) => client.closeCount)).toEqual([1]);
		expect(supervisor.getState().servers).toEqual([]);
	});

	it("closes a process that finishes starting after its generation was retired", async () => {
		const { clients, cache, supervisor } = setup({ docs: stdio("docs") });
		cache.seed("docs", stdio("docs"));
		let release = () => {};
		clients.initializeGates.set(
			"docs",
			new Promise<void>((resolve) => {
				release = resolve;
			}),
		);
		await supervisor.initialize();
		const client = supervisor.getServerBinding("docs")?.client;
		if (!client) throw new Error("Missing idle client");

		const call = client.callTool("tool-docs").catch((error: unknown) => error);
		await vi.waitFor(() => expect(clients.created("docs")).toHaveLength(1));
		const shutdown = supervisor.shutdown();
		release();
		await shutdown;

		expect(await call).toBeInstanceOf(Error);
		expect(clients.created("docs")[0]?.calls).toEqual([]);
		expect(clients.created("docs")[0]?.closeCount).toBe(1);
	});

	it("keeps published tools registered across activation and re-registers only drifted ones", async () => {
		const { clients, cache, supervisor } = setup({ docs: stdio("docs") });
		cache.seed("docs", stdio("docs"), { tools: [toolNamed("same"), toolNamed("moved", { a: {} })] });
		clients.liveTools.set("docs", [toolNamed("same"), toolNamed("moved", { b: {} })]);
		await supervisor.initialize();
		const registry = new RecordingRegistry();
		const synchronizer = createMcpRuntimeToolSynchronizer(createMcpServerRuntimeToolSource(supervisor), registry);

		await synchronizer.refresh();
		expect(registry.registerCalls).toEqual(["mcp_docs_same", "mcp_docs_moved"]);
		const result = await registry.tools.get("mcp_docs_same")?.execute({
			sessionId: "session",
			turnId: "turn",
			toolCallId: "call",
			input: {},
			signal: new AbortController().signal,
		});
		expect(result).toMatchObject({ content: [{ text: "docs:same" }] });
		expect(supervisor.getServerBinding("docs")?.view.status).toBe("ready");

		await synchronizer.refresh();

		expect(registry.unregisterCalls).toEqual(["mcp_docs_moved"]);
		expect(registry.registerCalls).toEqual(["mcp_docs_same", "mcp_docs_moved", "mcp_docs_moved"]);
		synchronizer.dispose();
	});

	it("starts only the server that has a pending persisted task", async () => {
		const { clients, cache, supervisor } = setup({ quiet: stdio("quiet"), busy: stdio("busy") });
		cache.seed("quiet", stdio("quiet"));
		cache.seed("busy", stdio("busy"));
		await supervisor.initialize();
		const pending: McpTaskExecutionSnapshot = {
			id: "task-1",
			taskId: "remote-1",
			sessionId: "session",
			turnId: "turn",
			toolCallId: "call",
			serverName: "busy",
			toolName: "tool-busy",
			status: "working",
			createdAt: "2026-08-30T00:00:00.000Z",
			lastUpdatedAt: "2026-08-30T00:00:00.000Z",
			ttlMs: null,
		};
		const coordinator = new McpTaskExecutionCoordinator({
			store: { list: async () => [pending], upsert: async () => undefined },
		});

		await coordinator.recover(supervisor.getReadyServerBindings());

		await vi.waitFor(() => expect(clients.created("busy")[0]?.taskWaits).toEqual(["remote-1"]));
		expect(clients.created("quiet")).toEqual([]);
		expect(supervisor.getServerBinding("busy")?.view.status).toBe("ready");
		expect(supervisor.getServerBinding("quiet")?.view.status).toBe("idle");
	});

	it("behaves exactly as before when no catalog cache is configured", async () => {
		const clients = new FakeClientFactory();
		const supervisor = createSupervisor(new MutableConfigSource({ docs: stdio("docs") }), clients.create);

		await supervisor.initialize();

		expect(clients.created("docs")).toHaveLength(1);
		expect(supervisor.getServerBinding("docs")?.view.status).toBe("ready");
		expect(supervisor.getStats().idleServers).toBe(0);
	});

	it("closes a server started only to list its tools, and starts it again on the first call", async () => {
		vi.useFakeTimers();
		try {
			const { clients, supervisor } = setup(
				{ docs: stdio("docs"), remote: http("remote") },
				{ stdioIdleTimeoutMs: 1_000 },
			);
			await supervisor.initialize();
			const initial = supervisor.getServerBinding("docs");
			const client = initial?.client;
			if (!client) throw new Error("Missing client");
			expect(initial?.view.status).toBe("ready");

			await vi.advanceTimersByTimeAsync(1_000);
			expect(clients.created("docs")[0]?.closeCount).toBe(1);
			expect(supervisor.getServerBinding("docs")?.view).toMatchObject({
				status: "idle",
				generation: initial?.view.generation,
				pid: undefined,
			});
			expect(supervisor.getServerBinding("remote")?.view.status).toBe("ready");

			expect(await client.callTool("tool-docs")).toEqual({ content: [{ type: "text", text: "docs:tool-docs" }] });
			expect(clients.created("docs")).toHaveLength(2);
			expect(supervisor.getServerBinding("docs")?.view).toMatchObject({
				status: "ready",
				generation: initial?.view.generation,
			});
			await supervisor.shutdown();
		} finally {
			vi.useRealTimers();
		}
	});

	it.each(["eager", "cached"])(
		"never closes a %s server that has been called, since it may hold state",
		async (start) => {
			vi.useFakeTimers();
			try {
				const { clients, cache, supervisor } = setup({ browser: stdio("browser") }, { stdioIdleTimeoutMs: 1_000 });
				if (start === "cached") cache.seed("browser", stdio("browser"), { tools: [toolNamed("tool-browser")] });
				await supervisor.initialize();
				await supervisor.getServerBinding("browser")?.client?.callTool("tool-browser");

				await vi.advanceTimersByTimeAsync(60_000);
				expect(await supervisor.reclaimIdleStdioServers()).toBe(0);

				expect(clients.created("browser")).toHaveLength(1);
				expect(clients.created("browser")[0]?.closeCount).toBe(0);
				expect(supervisor.getServerBinding("browser")?.view.status).toBe("ready");
				await supervisor.shutdown();
			} finally {
				vi.useRealTimers();
			}
		},
	);

	it("does not suspend a stdio server while a lease is held, and reclaims eager stdio servers on demand", async () => {
		const { clients, supervisor } = setup({ eager: stdio("eager") }, { stdioIdleTimeoutMs: 60_000 });
		await supervisor.initialize();
		expect(clients.created("eager")).toHaveLength(1);
		expect(supervisor.getServerBinding("eager")?.view.status).toBe("ready");

		const lease = supervisor.getServerBinding("eager")?.acquireLease();
		if (!lease) throw new Error("Missing lease");
		expect(await supervisor.reclaimIdleStdioServers()).toBe(0);
		expect(clients.created("eager")[0]?.closeCount).toBe(0);

		await lease.release();
		expect(await supervisor.reclaimIdleStdioServers()).toBe(1);
		expect(clients.created("eager")[0]?.closeCount).toBe(1);
		expect(supervisor.getServerBinding("eager")?.view.status).toBe("idle");

		const result = await supervisor.getServerBinding("eager")?.client?.callTool("tool-eager");
		expect(result).toEqual({ content: [{ type: "text", text: "eager:tool-eager" }] });
		expect(clients.created("eager")).toHaveLength(2);
		await supervisor.shutdown();
	});
});

function setup(
	servers: Record<string, McpServerConfig>,
	options: { onDiagnostic?: (message: string) => void; stdioIdleTimeoutMs?: number } = {},
	clients = new FakeClientFactory(),
) {
	const source = new MutableConfigSource(servers);
	const cache = new MemoryCatalogCache();
	const supervisor = createSupervisor(source, clients.create, { catalogCache: cache, ...options });
	return { source, clients, cache, supervisor };
}

class RecordingRegistry implements McpRuntimeToolRegistry {
	readonly tools = new Map<string, RuntimeToolDefinition>();
	readonly registerCalls: string[] = [];
	readonly unregisterCalls: string[] = [];

	register(tool: RuntimeToolDefinition): void {
		this.registerCalls.push(tool.name);
		this.tools.set(tool.name, tool);
	}

	unregister(toolName: string): boolean {
		this.unregisterCalls.push(toolName);
		return this.tools.delete(toolName);
	}
}
