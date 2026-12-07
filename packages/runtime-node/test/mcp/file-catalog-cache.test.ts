import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	createNodeMcpSupervisor,
	FileMcpServerCatalogCache,
	type McpClientHandle,
	type McpConfig,
	type McpConfigSource,
	type McpServerCatalog,
	type McpServerConfig,
	type McpTool,
} from "../../src/mcp/index.js";

const secretConfig: McpServerConfig = {
	command: "npx",
	args: ["-y", "docs-server", "--api-key=sk-arg-secret"],
	env: { TOKEN: "sk-env-secret" },
};

const catalog: McpServerCatalog = {
	savedAt: 1_700_000_000_000,
	tools: [{ name: "search", description: "Search docs", inputSchema: { type: "object", properties: { q: {} } } }],
	resources: [{ uri: "docs://index", name: "index" }],
	serverInfo: { name: "docs", version: "1.2.3" },
};

describe("FileMcpServerCatalogCache", () => {
	const directories: string[] = [];

	afterEach(async () => {
		await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
	});

	async function createCache() {
		const root = await mkdtemp(join(tmpdir(), "vetta-mcp-catalog-"));
		directories.push(root);
		const directory = join(root, "cache", "mcp-catalog");
		return { directory, cache: new FileMcpServerCatalogCache({ directory }) };
	}

	it("returns what was written for the same server and exact config", async () => {
		const { cache } = await createCache();

		expect(await cache.read("docs", secretConfig)).toBeUndefined();
		await cache.write("docs", secretConfig, catalog);

		expect(await cache.read("docs", secretConfig)).toEqual(catalog);
		expect(await cache.read("docs", { ...secretConfig, args: ["-y", "docs-server"] })).toBeUndefined();
		expect(await cache.read("other", secretConfig)).toBeUndefined();
	});

	it("keeps the config, including env and args, out of the file", async () => {
		const { cache, directory } = await createCache();

		await cache.write("docs", secretConfig, catalog);

		const files = await readdir(directory);
		expect(files).toHaveLength(1);
		const text = await readFile(join(directory, files[0] ?? ""), "utf-8");
		for (const secret of ["sk-env-secret", "sk-arg-secret", "TOKEN", "npx"]) expect(text).not.toContain(secret);
		expect(files[0]).not.toContain("docs");
	});

	it("overwrites an earlier catalog atomically without leaving temporary files", async () => {
		const { cache, directory } = await createCache();
		const updated: McpServerCatalog = { ...catalog, savedAt: catalog.savedAt + 1, tools: [] };

		await Promise.all([cache.write("docs", secretConfig, catalog), cache.write("docs", secretConfig, updated)]);

		expect(await readdir(directory)).toHaveLength(1);
		const read = await cache.read("docs", secretConfig);
		expect([catalog.savedAt, updated.savedAt]).toContain(read?.savedAt);
	});

	it("treats corrupt, malformed and unknown-version files as a miss", async () => {
		const { cache, directory } = await createCache();
		await cache.write("docs", secretConfig, catalog);
		const [file] = await readdir(directory);
		const path = join(directory, file ?? "");
		const good = JSON.parse(await readFile(path, "utf-8")) as Record<string, unknown>;

		const variants: unknown[] = [
			"not json at all {",
			{ ...good, version: 2 },
			{ ...good, version: undefined },
			{ ...good, savedAt: "yesterday" },
			{ ...good, tools: [{ description: "no name" }] },
			{ ...good, tools: "nope" },
			{ ...good, resources: [{ uri: 1 }] },
			{ ...good, serverInfo: { name: "no version" } },
			null,
			[],
		];
		for (const variant of variants) {
			await writeFile(path, typeof variant === "string" ? variant : JSON.stringify(variant), "utf-8");
			expect(await cache.read("docs", secretConfig)).toBeUndefined();
		}
	});

	it("lets a later session start a cached stdio server on first use", async () => {
		const { cache } = await createCache();
		const created: string[] = [];
		const source: McpConfigSource = {
			loadGlobal: () => null,
			loadProject: () => null,
			loadMerged: (): McpConfig => ({ mcpServers: { docs: secretConfig } }),
			getMergedSignature: () => "v1",
			getConfigPaths: () => ({ global: "global.json", project: "project.json" }),
		};
		const compose = () =>
			createNodeMcpSupervisor({
				projectRoot: "/tmp/project",
				agentDir: "/tmp/agent",
				clientVersion: "1.0.0",
				configSource: source,
				includeBuiltinServers: false,
				catalogCache: cache,
				clientFactory: (name) => {
					created.push(name);
					return fakeClient(name, catalog.tools);
				},
			}).supervisor;

		const first = compose();
		await first.initialize();
		await first.shutdown();
		await waitFor(async () => (await cache.read("docs", secretConfig)) !== undefined);
		expect(created).toEqual(["docs"]);

		const second = compose();
		await second.initialize();
		expect(created).toEqual(["docs"]);
		expect(second.getServerBinding("docs")?.view).toMatchObject({ status: "idle", tools: [{ name: "search" }] });

		await second.getServerBinding("docs")?.client?.callTool("search", { q: "x" });
		expect(created).toEqual(["docs", "docs"]);
		expect(second.getServerBinding("docs")?.view.status).toBe("ready");
		await second.shutdown();
	});
});

async function waitFor(condition: () => Promise<boolean>): Promise<void> {
	for (let attempt = 0; attempt < 100; attempt += 1) {
		if (await condition()) return;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	throw new Error("Condition was not met in time");
}

function fakeClient(name: string, tools: readonly McpTool[]): McpClientHandle {
	return {
		initialize: async () => ({
			protocolVersion: "test",
			serverInfo: { name, version: "1" },
			capabilities: { tools: {}, resources: {} },
		}),
		listTools: async () => ({ tools: [...tools] }),
		listResources: async () => ({ resources: [{ uri: "docs://index", name: "index" }] }),
		callTool: async () => ({ content: [{ type: "text", text: "ok" }] }),
		readResource: async () => ({ contents: [] }),
		listPrompts: async () => ({ prompts: [] }),
		close: async () => undefined,
		getName: () => name,
		getPid: () => undefined,
		isClientInitialized: () => true,
	};
}
