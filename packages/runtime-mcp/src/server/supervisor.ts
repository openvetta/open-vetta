import { isMcpAuthRequiredError, type McpClientHandle, type RuntimeMcpClientFactory } from "../client/index.js";
import type { McpConfigSource } from "../config/index.js";
import {
	isStdioServerConfig,
	type McpClientCapabilities,
	type McpClientInfo,
	type McpConfig,
	type McpResource,
	type McpServerConfig,
	type McpServerInfo,
	type McpServerInteractionHandlers,
	type McpServerStatus,
	type McpTool,
} from "../protocol/index.js";
import { DEFAULT_MCP_CATALOG_MAX_AGE_MS, type McpServerCatalog, type McpServerCatalogCache } from "./catalog-cache.js";
import type {
	McpDynamicServerSet,
	McpServerBinding,
	McpServerBindingLease,
	McpServerDisconnectOutcome,
	McpServerSupervisorState,
	McpServerSupervisorStats,
	McpServerView,
} from "./contracts.js";
import { LazyMcpClient, type McpLazyActivation, type McpToolDrift } from "./lazy-client.js";

interface ManagedMcpServer {
	readonly generation: number;
	name: string;
	config: McpServerConfig;
	status: McpServerStatus;
	serverInfo?: McpServerInfo;
	client?: McpClientHandle;
	lazyClient?: LazyMcpClient;
	idleTimer?: ReturnType<typeof setTimeout>;
	tools: McpTool[];
	resources: McpResource[];
	error?: string;
	pid?: number;
	startedAt?: number;
	activeLeases: number;
	retired: boolean;
	closePromise?: Promise<void>;
	readonly unusedWaiters: Array<() => void>;
}

export interface McpServerSupervisorOptions {
	readonly configSource: McpConfigSource;
	readonly clientFactory: RuntimeMcpClientFactory;
	readonly protocolVersion: string;
	readonly clientInfo: McpClientInfo;
	readonly enabled?: boolean;
	readonly debug?: boolean;
	readonly onDiagnostic?: (message: string) => void;
	readonly interactionHandlers?: McpServerInteractionHandlers;
	/** Additional product capabilities such as negotiated MCP extensions. */
	readonly clientCapabilities?: McpClientCapabilities;
	readonly authRequiredErrorMatcher?: (error: unknown) => boolean;
	/** Product-owned defaults. File config may override the same name. */
	readonly builtinServers?: Readonly<Record<string, McpServerConfig>>;
	/**
	 * With a fresh cached catalog, a stdio server is published as `idle` and only started on first use.
	 * Without one every server starts eagerly.
	 */
	readonly catalogCache?: McpServerCatalogCache;
	/** A cached catalog older than this is ignored. Defaults to 7 days. */
	readonly catalogMaxAgeMs?: number;
	/**
	 * Idle timeout in milliseconds before a started stdio server is closed back to `idle` state.
	 * Preserves the server generation and published tool catalog; disabled (0) by default.
	 */
	readonly stdioIdleTimeoutMs?: number;
}

const MCP_CANDIDATE_RETRY_BACKOFF_MS = 30_000;

/**
 * Owns MCP server lifecycle and file/dynamic config reconciliation.
 * Product-specific auth UX and tool adaptation remain in host adapters.
 */
export class McpServerSupervisor {
	private readonly servers = new Map<string, ManagedMcpServer>();
	private readonly retiredServers = new Set<ManagedMcpServer>();
	private readonly configSource: McpConfigSource;
	private readonly clientFactory: RuntimeMcpClientFactory;
	private readonly protocolVersion: string;
	private readonly clientInfo: McpClientInfo;
	private readonly debug: boolean;
	private readonly onDiagnostic?: (message: string) => void;
	private readonly interactionHandlers?: McpServerInteractionHandlers;
	private readonly clientCapabilities?: McpClientCapabilities;
	private readonly authRequiredErrorMatcher: (error: unknown) => boolean;
	private readonly catalogCache?: McpServerCatalogCache;
	private readonly catalogMaxAgeMs: number;
	private readonly stdioIdleTimeoutMs: number;
	private enabled: boolean;
	private readonly builtinServers = new Map<string, McpServerConfig>();
	private dynamicServers = new Map<string, McpServerConfig>();
	private dynamicSignature = "none";
	private lastSignature: string | undefined;
	private globalConfig: McpConfig | undefined;
	private projectConfig: McpConfig | undefined;
	private reconcileRevision = 0;
	/** 候选代失败时的配置签名；同一签名在退避窗口内不重试，避免每轮 prompt 都被同一个坏 server 拖住。 */
	private failedSignature: string | undefined;
	private retryNotBefore = 0;
	private lastGeneration = 0;

	constructor(options: McpServerSupervisorOptions) {
		this.configSource = options.configSource;
		this.clientFactory = options.clientFactory;
		this.protocolVersion = options.protocolVersion;
		this.clientInfo = options.clientInfo;
		this.enabled = options.enabled ?? true;
		this.debug = options.debug ?? false;
		this.onDiagnostic = options.onDiagnostic;
		this.interactionHandlers = options.interactionHandlers;
		this.clientCapabilities = options.clientCapabilities;
		this.authRequiredErrorMatcher = options.authRequiredErrorMatcher ?? isMcpAuthRequiredError;
		this.catalogCache = options.catalogCache;
		this.catalogMaxAgeMs = options.catalogMaxAgeMs ?? DEFAULT_MCP_CATALOG_MAX_AGE_MS;
		this.stdioIdleTimeoutMs = options.stdioIdleTimeoutMs ?? 0;
		for (const [name, config] of Object.entries(options.builtinServers ?? {})) {
			if (name && !name.includes("_")) this.builtinServers.set(name, config);
		}
	}

	async initialize(): Promise<void> {
		if (!this.enabled) {
			this.log("MCP is disabled, skipping initialization");
			return;
		}

		try {
			this.globalConfig = this.configSource.loadGlobal() ?? undefined;
			this.projectConfig = this.configSource.loadProject() ?? undefined;
			const config = this.loadEffectiveConfig();
			const entries: Array<readonly [string, McpServerConfig]> = [];
			for (const [name, serverConfig] of Object.entries(config.mcpServers)) {
				if (serverConfig.disabled) {
					this.log(`Skipping disabled server: ${name}`);
					continue;
				}
				entries.push([name, serverConfig]);
			}
			await Promise.allSettled(await this.launchServers(entries, true));
			this.lastSignature = this.combinedSignature();
			this.log(`Initialized ${this.servers.size} MCP servers`);
		} catch (error) {
			this.log(`Failed to initialize MCP servers: ${getErrorMessage(error)}`);
			throw error;
		}
	}

	async setDynamicServers(next: McpDynamicServerSet): Promise<boolean> {
		if (!this.enabled) {
			this.dynamicServers.clear();
			this.dynamicSignature = "none";
			return false;
		}
		if (next.signature === this.dynamicSignature && mapsEqualConfig(this.dynamicServers, next.servers)) {
			return false;
		}
		this.dynamicServers = new Map(next.servers);
		this.dynamicSignature = next.signature;
		return this.reconcileToEffectiveConfig();
	}

	hasConfigChanged(): boolean {
		if (!this.enabled) return false;
		return this.lastSignature !== this.combinedSignature();
	}

	async reloadIfChanged(): Promise<boolean> {
		if (!this.enabled) return false;
		const signature = this.combinedSignature();
		if (this.lastSignature !== undefined && this.lastSignature === signature) return false;
		if (this.failedSignature === signature && Date.now() < this.retryNotBefore) return false;
		this.log("MCP config changed, diff-reloading");
		return this.reconcileToEffectiveConfig();
	}

	async reload(): Promise<void> {
		this.log("Reloading MCP configuration");
		this.lastSignature = undefined;
		await this.reconcileToEffectiveConfig();
	}

	async restartServer(name: string, config: McpServerConfig): Promise<void> {
		const current = this.servers.get(name);
		if (config.disabled) {
			if (current) {
				this.servers.delete(name);
				await this.retireServer(current);
			}
			return;
		}
		const candidate = await this.startServer(name, config, false);
		if (candidate.status !== "ready") {
			if (current) {
				await this.retireServer(candidate);
				this.log(`Server ${name} candidate failed; keeping last-known-good generation`);
			} else {
				this.servers.set(name, candidate);
			}
			return;
		}
		this.servers.set(name, candidate);
		if (current) await this.retireServer(current);
	}

	async disconnectServer(name: string, outcome: McpServerDisconnectOutcome): Promise<void> {
		const server = this.servers.get(name);
		if (!server) return;
		this.servers.delete(name);
		await this.retireServer(server);
		this.servers.set(name, this.createServer(name, server.config, outcome.status, outcome.error));
	}

	async enableServer(name: string): Promise<void> {
		const server = this.servers.get(name);
		if (!server) throw new Error(`Server '${name}' not found`);
		if (isLive(server.status)) {
			this.log(`Server ${name} is already enabled`);
			return;
		}
		const candidate = await this.startServer(name, { ...server.config, disabled: false }, false);
		if (candidate.status !== "ready") {
			await this.retireServer(candidate);
			this.log(`Server ${name} enable failed; keeping stopped generation`);
			return;
		}
		this.servers.set(name, candidate);
		await this.retireServer(server);
	}

	async disableServer(name: string): Promise<void> {
		const server = this.servers.get(name);
		if (!server) throw new Error(`Server '${name}' not found`);
		const config = { ...server.config, disabled: true };
		this.servers.delete(name);
		await this.retireServer(server);
		this.servers.set(name, this.createServer(name, config, "stopped"));
		this.log(`Server ${name} disabled`);
	}

	/** Suspends every idle stdio server back to `idle` state without changing tool definitions or generations. */
	async reclaimIdleStdioServers(): Promise<number> {
		let suspended = 0;
		for (const server of [...this.servers.values()]) {
			if (await this.suspendStdioServer(server)) suspended += 1;
		}
		return suspended;
	}

	async shutdown(): Promise<void> {
		this.log("Shutting down all MCP servers");
		const generations = [...this.servers.values(), ...this.retiredServers];
		this.servers.clear();
		for (const server of generations) await this.retireServer(server);
		await Promise.all(generations.map((server) => this.waitForServerDisposal(server)));
		this.log("All MCP servers shut down");
	}

	getServerBinding(name: string): McpServerBinding | undefined {
		const server = this.servers.get(name);
		return server ? toBinding(server, () => this.acquireServerLease(server)) : undefined;
	}

	getServerBindings(): McpServerBinding[] {
		return [...this.servers.values()].map((server) => toBinding(server, () => this.acquireServerLease(server)));
	}

	/** Bindings that can serve calls: started servers and idle ones that start on first use. */
	getReadyServerBindings(): McpServerBinding[] {
		return [...this.servers.values()]
			.filter((server) => isLive(server.status) && server.client !== undefined)
			.map((server) => toBinding(server, () => this.acquireServerLease(server)));
	}

	getState(): McpServerSupervisorState {
		return {
			enabled: this.enabled,
			servers: [...this.servers.values()].map(toView),
			globalConfig: this.globalConfig,
			projectConfig: this.projectConfig,
		};
	}

	getStats(): McpServerSupervisorStats {
		let readyServers = 0;
		let idleServers = 0;
		let errorServers = 0;
		let totalTools = 0;
		let totalResources = 0;
		for (const server of this.servers.values()) {
			if (isLive(server.status)) {
				if (server.status === "ready") readyServers++;
				else idleServers++;
				totalTools += server.tools.length;
				totalResources += server.resources.length;
			} else if (server.status === "error") {
				errorServers++;
			}
		}
		return {
			totalServers: this.servers.size,
			readyServers,
			idleServers,
			errorServers,
			totalTools,
			totalResources,
			retiredServers: this.retiredServers.size,
			activeLeases: [...this.servers.values(), ...this.retiredServers].reduce(
				(total, server) => total + server.activeLeases,
				0,
			),
		};
	}

	isEnabled(): boolean {
		return this.enabled;
	}

	setEnabled(enabled: boolean): void {
		this.enabled = enabled;
	}

	getConfigPaths(): { readonly global: string; readonly project: string } {
		return this.configSource.getConfigPaths();
	}

	private loadEffectiveConfig(): McpConfig {
		const merged = this.configSource.loadMerged();
		const mcpServers: Record<string, McpServerConfig> = Object.fromEntries(this.builtinServers);
		Object.assign(mcpServers, merged.mcpServers);
		for (const [name, config] of this.dynamicServers) mcpServers[name] = config;
		return { mcpServers };
	}

	private combinedSignature(): string {
		return `${this.configSource.getMergedSignature()}|dynamic:${this.dynamicSignature}`;
	}

	private async startServer(name: string, config: McpServerConfig, publish = true): Promise<ManagedMcpServer> {
		this.log(`Initializing server: ${name}`);
		const server = this.createServer(name, config, "starting");
		if (publish) this.servers.set(name, server);

		try {
			const { client, catalogComplete } = await this.connectClient(server, (connectedClient) => {
				server.client = connectedClient;
			});
			if (isStdioServerConfig(config) && this.stdioIdleTimeoutMs > 0) {
				const lazyClient = new LazyMcpClient(name, () => this.activateServer(server), {
					initialActive: client,
					onActivity: () => this.scheduleServerIdleShutdown(server),
				});
				server.lazyClient = lazyClient;
				server.client = lazyClient;
			}
			server.status = "ready";
			server.error = undefined;
			if (publish && this.servers.get(name) !== server) {
				await this.retireServer(server);
				return server;
			}
			this.log(`Server ${name} is ready`);
			if (catalogComplete) this.persistCatalog(server);
			this.scheduleServerIdleShutdown(server);
		} catch (error) {
			server.client = undefined;
			server.lazyClient = undefined;
			this.markFailed(server, error);
		}
		return server;
	}

	/** Publishes a server from its cached catalog without spawning it, or starts it when no usable catalog exists. */
	private async launchServers(
		entries: ReadonlyArray<readonly [string, McpServerConfig]>,
		publish: boolean,
	): Promise<Array<Promise<ManagedMcpServer>>> {
		// Read every catalog before starting anything so servers are published in config order.
		const catalogs = await Promise.all(entries.map(([name, config]) => this.readFreshCatalog(name, config)));
		return entries.map(([name, config], index) => {
			const catalog = catalogs[index];
			return catalog
				? Promise.resolve(this.createIdleServer(name, config, catalog, publish))
				: this.startServer(name, config, publish);
		});
	}

	private async readFreshCatalog(name: string, config: McpServerConfig): Promise<McpServerCatalog | undefined> {
		if (!this.catalogCache || !isStdioServerConfig(config)) return undefined;
		try {
			const catalog = await this.catalogCache.read(name, config);
			if (!catalog) return undefined;
			if (Date.now() - catalog.savedAt >= this.catalogMaxAgeMs) {
				this.log(`Cached catalog for ${name} is stale, starting it now`);
				return undefined;
			}
			return catalog;
		} catch (error) {
			this.log(`Failed to read cached catalog for ${name}: ${getErrorMessage(error)}`);
			return undefined;
		}
	}

	private createIdleServer(
		name: string,
		config: McpServerConfig,
		catalog: McpServerCatalog,
		publish: boolean,
	): ManagedMcpServer {
		const server = this.createServer(name, config, "idle");
		server.tools = [...catalog.tools];
		server.resources = [...catalog.resources];
		server.serverInfo = catalog.serverInfo;
		const lazyClient = new LazyMcpClient(name, () => this.activateServer(server), {
			onActivity: () => this.scheduleServerIdleShutdown(server),
		});
		server.lazyClient = lazyClient;
		server.client = lazyClient;
		if (publish) this.servers.set(name, server);
		this.log(`Server ${name} idle with ${server.tools.length} cached tools`);
		return server;
	}

	/**
	 * Starts the process behind an idle generation. The generation object stays the same,
	 * so tools published from it keep their identity; only live tools and the cache change.
	 */
	private async activateServer(server: ManagedMcpServer): Promise<McpLazyActivation> {
		this.log(`Starting idle server on first use: ${server.name}`);
		const published = server.tools;
		try {
			const { client, catalogComplete } = await this.connectClient(server);
			server.status = "ready";
			server.error = undefined;
			this.log(`Server ${server.name} is ready`);
			const drift = diffTools(published, server.tools);
			if (drift.size > 0) {
				this.log(`Server ${server.name} tools changed since cached catalog: ${[...drift.keys()].join(", ")}`);
			}
			if (catalogComplete) this.persistCatalog(server);
			this.scheduleServerIdleShutdown(server);
			return { client, drift };
		} catch (error) {
			this.markFailed(server, error);
			throw error;
		}
	}

	private persistCatalog(server: ManagedMcpServer): void {
		const cache = this.catalogCache;
		if (!cache || !isStdioServerConfig(server.config)) return;
		const catalog: McpServerCatalog = {
			tools: server.tools,
			resources: server.resources,
			serverInfo: server.serverInfo,
			savedAt: Date.now(),
		};
		void (async () => {
			try {
				await cache.write(server.name, server.config, catalog);
			} catch (error) {
				this.log(`Failed to write cached catalog for ${server.name}: ${getErrorMessage(error)}`);
			}
		})();
	}

	/**
	 * Spawns a client for `server`, handshakes and fills the discovered state.
	 * `adopt` receives the client before the handshake so a concurrent retirement can close it mid-start.
	 * A half-started client is closed before the error propagates.
	 * `catalogComplete` is false when a listing failed, so the result must not be cached as the full catalog.
	 */
	private async connectClient(
		server: ManagedMcpServer,
		adopt?: (client: McpClientHandle) => void,
	): Promise<{ readonly client: McpClientHandle; readonly catalogComplete: boolean }> {
		const { name, config } = server;
		const startedAt = Date.now();
		let client: McpClientHandle | undefined;
		try {
			client = this.clientFactory(name, config, {
				debug: this.debug || config.debug,
				onDiagnostic: (message) => this.log(message),
				interactionHandlers: this.interactionHandlers,
			});
			adopt?.(client);
			server.startedAt = Date.now();
			const result = await client.initialize({
				protocolVersion: this.protocolVersion,
				clientInfo: this.clientInfo,
				capabilities: buildClientCapabilities(this.interactionHandlers, this.clientCapabilities),
			});
			const handshakeMs = Date.now() - startedAt;
			server.serverInfo = result.serverInfo;
			server.pid = client.getPid();

			let toolsMs = 0;
			let resourcesMs = 0;
			let catalogComplete = true;
			if (result.capabilities?.tools) {
				const toolsStartedAt = Date.now();
				try {
					server.tools = keepPublishedOrder(server.tools, (await client.listTools()).tools);
					this.log(`Server ${name} provides ${server.tools.length} tools`);
				} catch (error) {
					catalogComplete = false;
					this.log(`Failed to list tools for ${name}: ${getErrorMessage(error)}`);
				} finally {
					toolsMs = Date.now() - toolsStartedAt;
				}
			}
			if (result.capabilities?.resources) {
				const resourcesStartedAt = Date.now();
				try {
					server.resources = (await client.listResources()).resources;
					this.log(`Server ${name} provides ${server.resources.length} resources`);
				} catch (error) {
					catalogComplete = false;
					this.log(`Failed to list resources for ${name}: ${getErrorMessage(error)}`);
				} finally {
					resourcesMs = Date.now() - resourcesStartedAt;
				}
			}
			this.log(
				`MCP server startup timing name=${name} handshakeMs=${handshakeMs} toolsMs=${toolsMs} resourcesMs=${resourcesMs} totalMs=${Date.now() - startedAt}`,
			);
			return { client, catalogComplete };
		} catch (error) {
			if (client) {
				try {
					await client.close();
				} catch (closeError) {
					this.log(`Error closing failed server ${name}: ${getErrorMessage(closeError)}`);
				}
			}
			throw error;
		}
	}

	private markFailed(server: ManagedMcpServer, error: unknown): void {
		server.error = getErrorMessage(error);
		if (this.authRequiredErrorMatcher(error)) {
			server.status = "needs_auth";
			this.log(`Server ${server.name} needs OAuth authorization`);
			return;
		}
		server.status = "error";
		this.log(`Failed to initialize server ${server.name}: ${server.error}`);
	}

	private createServer(
		name: string,
		config: McpServerConfig,
		status: McpServerStatus,
		error?: string,
	): ManagedMcpServer {
		return createManagedServer(++this.lastGeneration, name, config, status, error);
	}

	private async reconcileToEffectiveConfig(): Promise<boolean> {
		const revision = ++this.reconcileRevision;
		let config: McpConfig;
		try {
			config = this.loadEffectiveConfig();
		} catch (error) {
			this.log(`Failed to load effective MCP config, keeping current state: ${getErrorMessage(error)}`);
			this.lastSignature = this.combinedSignature();
			return false;
		}

		const candidates = new Map<string, ManagedMcpServer>();
		const changedEntries: Array<readonly [string, McpServerConfig]> = [];
		for (const [name, nextConfig] of Object.entries(config.mcpServers)) {
			const current = this.servers.get(name);
			if (nextConfig.disabled || (current && configsEqual(current.config, nextConfig))) continue;
			changedEntries.push([name, nextConfig]);
		}
		for (const result of await Promise.allSettled(await this.launchServers(changedEntries, false))) {
			if (result.status === "fulfilled") candidates.set(result.value.name, result.value);
		}
		if (revision !== this.reconcileRevision) {
			await Promise.all([...candidates.values()].map((candidate) => this.retireServer(candidate)));
			return false;
		}
		const failed = [...candidates.values()].filter((candidate) => !isLive(candidate.status));
		if (failed.length > 0) {
			await Promise.all([...candidates.values()].map((candidate) => this.retireServer(candidate)));
			// 不推进 lastSignature：配置未真正生效，退避期过后下一次 reload 要重试，
			// 否则新增 server 首次启动失败（冷启动下载超时等）会永久丢失直到重启。
			this.failedSignature = this.combinedSignature();
			this.retryNotBefore = Date.now() + MCP_CANDIDATE_RETRY_BACKOFF_MS;
			this.log(
				`MCP candidate generation failed for ${failed.map(({ name }) => name).join(", ")}; keeping complete last-known-good generation`,
			);
			return false;
		}

		let changed = false;
		const retired: ManagedMcpServer[] = [];
		for (const [name, current] of [...this.servers]) {
			const nextConfig = config.mcpServers[name];
			if (nextConfig && configsEqual(current.config, nextConfig)) continue;
			const candidate = candidates.get(name);
			if (candidate) this.servers.set(name, candidate);
			else this.servers.delete(name);
			retired.push(current);
			changed = true;
		}
		for (const [name, candidate] of candidates) {
			if (this.servers.has(name)) continue;
			this.servers.set(name, candidate);
			changed = true;
		}
		// Publish the complete candidate set without an await so no Turn can observe
		// a mixture of old and new server generations during physical retirement.
		await Promise.all(retired.map((server) => this.retireServer(server)));
		this.globalConfig = this.configSource.loadGlobal() ?? undefined;
		this.projectConfig = this.configSource.loadProject() ?? undefined;
		this.lastSignature = this.combinedSignature();
		this.failedSignature = undefined;
		this.log(`Reconcile done, ${this.servers.size} servers active`);
		return changed;
	}

	private log(message: string): void {
		this.onDiagnostic?.(message);
	}

	private clearServerIdleTimer(server: ManagedMcpServer): void {
		if (server.idleTimer !== undefined) {
			clearTimeout(server.idleTimer);
			server.idleTimer = undefined;
		}
	}

	private scheduleServerIdleShutdown(server: ManagedMcpServer): void {
		this.clearServerIdleTimer(server);
		if (
			this.stdioIdleTimeoutMs <= 0 ||
			server.retired ||
			server.status !== "ready" ||
			!server.lazyClient ||
			server.activeLeases > 0 ||
			!isStdioServerConfig(server.config)
		) {
			return;
		}
		server.idleTimer = setTimeout(() => {
			server.idleTimer = undefined;
			void this.suspendStdioServer(server);
		}, this.stdioIdleTimeoutMs);
		(server.idleTimer as { unref?: () => void }).unref?.();
	}

	private async suspendStdioServer(server: ManagedMcpServer): Promise<boolean> {
		this.clearServerIdleTimer(server);
		if (
			server.retired ||
			server.status !== "ready" ||
			!server.lazyClient ||
			server.activeLeases > 0 ||
			!isStdioServerConfig(server.config)
		) {
			return false;
		}
		const suspended = await server.lazyClient.suspend();
		if (!suspended) return false;
		if (!server.retired && server.status === "ready" && !server.lazyClient.isClientInitialized()) {
			server.status = "idle";
			server.pid = undefined;
			this.log(`Server ${server.name} suspended to idle`);
		}
		return true;
	}

	private acquireServerLease(server: ManagedMcpServer): McpServerBindingLease {
		if (server.retired) throw new Error(`MCP server generation is retired: ${server.name}`);
		this.clearServerIdleTimer(server);
		server.activeLeases += 1;
		let released = false;
		return {
			view: toView(server),
			client: server.client,
			release: async () => {
				if (released) return;
				released = true;
				server.activeLeases -= 1;
				if (server.activeLeases === 0) {
					for (const resolve of server.unusedWaiters.splice(0)) resolve();
					await this.disposeRetiredServer(server);
					this.scheduleServerIdleShutdown(server);
				}
			},
		};
	}

	private async retireServer(server: ManagedMcpServer): Promise<void> {
		this.clearServerIdleTimer(server);
		if (!server.retired) {
			server.retired = true;
			this.retiredServers.add(server);
		}
		await this.disposeRetiredServer(server);
	}

	private async disposeRetiredServer(server: ManagedMcpServer): Promise<void> {
		if (!server.retired || server.activeLeases > 0) return;
		server.closePromise ??= (async () => {
			if (server.client) {
				try {
					await server.client.close();
				} catch (error) {
					this.log(`Error closing retired server ${server.name}: ${getErrorMessage(error)}`);
				}
			}
			server.client = undefined;
			this.retiredServers.delete(server);
		})();
		await server.closePromise;
	}

	private async waitForServerDisposal(server: ManagedMcpServer): Promise<void> {
		if (server.activeLeases > 0) {
			await new Promise<void>((resolve) => server.unusedWaiters.push(resolve));
		}
		await this.disposeRetiredServer(server);
	}
}

/** Statuses that serve calls: `idle` starts its process on the first one. */
function isLive(status: McpServerStatus): boolean {
	return status === "ready" || status === "idle";
}

/**
 * Tools already published keep their position; new ones follow in live order. The model sees
 * MCP tools in this order, so a server that lists the same tools differently on each start
 * would otherwise change the prompt and invalidate the provider's prompt cache.
 */
function keepPublishedOrder(published: readonly McpTool[], live: readonly McpTool[]): McpTool[] {
	const position = new Map(published.map((tool, index) => [tool.name, index]));
	const known = live.filter((tool) => position.has(tool.name));
	known.sort((left, right) => (position.get(left.name) ?? 0) - (position.get(right.name) ?? 0));
	return [...known, ...live.filter((tool) => !position.has(tool.name))];
}

/** Tools the model was shown that the live server no longer matches. New live tools are not drift. */
function diffTools(published: readonly McpTool[], live: readonly McpTool[]): Map<string, McpToolDrift> {
	const liveByName = new Map(live.map((tool) => [tool.name, tool]));
	const drift = new Map<string, McpToolDrift>();
	for (const tool of published) {
		const current = liveByName.get(tool.name);
		if (!current) drift.set(tool.name, { kind: "removed" });
		else if (JSON.stringify(current.inputSchema) !== JSON.stringify(tool.inputSchema)) {
			drift.set(tool.name, { kind: "changed", current });
		}
	}
	return drift;
}

function toView(server: ManagedMcpServer): McpServerView {
	return {
		generation: server.generation,
		name: server.name,
		config: server.config,
		status: server.status,
		serverInfo: server.serverInfo,
		tools: server.tools,
		resources: server.resources,
		error: server.error,
		pid: server.pid,
		startedAt: server.startedAt,
	};
}

function toBinding(server: ManagedMcpServer, acquireLease: () => McpServerBindingLease): McpServerBinding {
	return { view: toView(server), client: server.client, acquireLease };
}

function createManagedServer(
	generation: number,
	name: string,
	config: McpServerConfig,
	status: McpServerStatus,
	error?: string,
): ManagedMcpServer {
	return {
		generation,
		name,
		config: { ...config },
		status,
		tools: [],
		resources: [],
		...(error === undefined ? {} : { error }),
		activeLeases: 0,
		retired: false,
		unusedWaiters: [],
	};
}

function mapsEqualConfig(
	left: ReadonlyMap<string, McpServerConfig>,
	right: ReadonlyMap<string, McpServerConfig>,
): boolean {
	if (left.size !== right.size) return false;
	for (const [name, config] of left) {
		const other = right.get(name);
		if (!other || !configsEqual(other, config)) return false;
	}
	return true;
}

function configsEqual(left: McpServerConfig, right: McpServerConfig): boolean {
	return JSON.stringify(left) === JSON.stringify(right);
}

function buildClientCapabilities(
	handlers?: McpServerInteractionHandlers,
	additional: McpClientCapabilities = {},
): McpClientCapabilities {
	return {
		...additional,
		...(handlers?.roots ? { roots: {} } : {}),
		...(handlers?.sampling ? { sampling: {} } : {}),
		...(handlers?.elicitation ? { elicitation: { form: {}, url: {} } } : {}),
	};
}

function getErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
