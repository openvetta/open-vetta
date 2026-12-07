import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
	McpResource,
	McpServerCatalog,
	McpServerCatalogCache,
	McpServerConfig,
	McpServerInfo,
	McpTool,
} from "@vetta/runtime-mcp";

const CATALOG_FILE_VERSION = 1;

export interface FileMcpServerCatalogCacheOptions {
	/** Explicit cache directory; product-specific directory resolution stays in the caller. */
	readonly directory: string;
}

/**
 * One JSON file per server and exact config. The file name is a hash of both and the file holds
 * only the catalog, because a stdio config's `env` and `args` may carry secrets.
 */
export class FileMcpServerCatalogCache implements McpServerCatalogCache {
	constructor(private readonly options: FileMcpServerCatalogCacheOptions) {}

	async read(name: string, config: McpServerConfig): Promise<McpServerCatalog | undefined> {
		let text: string;
		try {
			text = await readFile(this.pathFor(name, config), "utf-8");
		} catch {
			return undefined;
		}
		try {
			return parseCatalogFile(JSON.parse(text));
		} catch {
			return undefined;
		}
	}

	async write(name: string, config: McpServerConfig, catalog: McpServerCatalog): Promise<void> {
		await mkdir(this.options.directory, { recursive: true });
		const path = this.pathFor(name, config);
		const temporaryPath = `${path}.${randomUUID()}.tmp`;
		const payload = {
			version: CATALOG_FILE_VERSION,
			savedAt: catalog.savedAt,
			tools: catalog.tools,
			resources: catalog.resources,
			...(catalog.serverInfo ? { serverInfo: catalog.serverInfo } : {}),
		};
		try {
			await writeFile(temporaryPath, `${JSON.stringify(payload)}\n`, "utf-8");
			await rename(temporaryPath, path);
		} catch (error) {
			await rm(temporaryPath, { force: true }).catch(() => undefined);
			throw error;
		}
	}

	private pathFor(name: string, config: McpServerConfig): string {
		const key = createHash("sha256")
			.update(`${name}\0${JSON.stringify(config)}`)
			.digest("hex");
		return join(this.options.directory, `${key}.json`);
	}
}

/** Anything unreadable or from another file version is a miss; the server then simply starts. */
function parseCatalogFile(value: unknown): McpServerCatalog | undefined {
	if (!isRecord(value) || value.version !== CATALOG_FILE_VERSION) return undefined;
	const { savedAt, tools, resources, serverInfo } = value;
	if (typeof savedAt !== "number" || !Number.isFinite(savedAt)) return undefined;
	if (!Array.isArray(tools) || !tools.every(isTool)) return undefined;
	if (!Array.isArray(resources) || !resources.every(isResource)) return undefined;
	if (serverInfo !== undefined && !isServerInfo(serverInfo)) return undefined;
	return { savedAt, tools, resources, ...(serverInfo ? { serverInfo } : {}) };
}

function isTool(value: unknown): value is McpTool {
	return isRecord(value) && typeof value.name === "string" && isRecord(value.inputSchema);
}

function isResource(value: unknown): value is McpResource {
	return isRecord(value) && typeof value.uri === "string" && typeof value.name === "string";
}

function isServerInfo(value: unknown): value is McpServerInfo {
	return isRecord(value) && typeof value.name === "string" && typeof value.version === "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
