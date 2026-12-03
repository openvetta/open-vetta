import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarketplaceDownloadStats, parseMarketplaceDownloadCounts } from "./marketplace-download-stats";

vi.mock("../../logger", () => ({ getAppLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));

const roots: string[] = [];
afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function cachePath(): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "vetta-download-stats-"));
	roots.push(root);
	return join(root, "official", "download-stats.json");
}

const body = (downloads: Record<string, unknown>) => JSON.stringify({ schemaVersion: 1, downloads });

describe("MarketplaceDownloadStats", () => {
	it("returns immediately, then announces fetched counts and restores them after a restart while offline", async () => {
		const path = await cachePath();
		const onChange = vi.fn();
		const online = new MarketplaceDownloadStats({
			url: "https://example.com/stats.json",
			cachePath: path,
			onChange,
			fetcher: async () => new Response(body({ rea: 103 })),
		});

		expect(await online.read()).toEqual({});
		await vi.waitFor(() => expect(onChange).toHaveBeenCalledOnce());
		expect(await online.read()).toEqual({ rea: 103 });
		await vi.waitFor(async () => expect(await readFile(path, "utf8")).toContain("103"));

		const offline = new MarketplaceDownloadStats({
			url: "https://example.com/stats.json",
			cachePath: path,
			onChange,
			fetcher: async () => Promise.reject(new Error("offline")),
		});
		expect(await offline.read()).toEqual({ rea: 103 });
		expect(onChange).toHaveBeenCalledOnce();
	});

	it("throttles background reads, retries failures sooner, and lets a manual refresh through", async () => {
		let now = 0;
		let status = 404;
		const fetcher = vi.fn(async () => new Response(body({ rea: 1 }), { status }));
		const stats = new MarketplaceDownloadStats({
			url: "https://example.com/stats.json",
			cachePath: await cachePath(),
			onChange: vi.fn(),
			fetcher,
			now: () => now,
		});
		const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

		await stats.read();
		await settle();
		await stats.read();
		expect(fetcher).toHaveBeenCalledTimes(1);

		now = 6 * 60_000;
		status = 200;
		await stats.read();
		await settle();
		now = 30 * 60_000;
		await stats.read();
		expect(fetcher).toHaveBeenCalledTimes(2);

		await stats.read(true);
		expect(fetcher).toHaveBeenCalledTimes(3);
	});

	it("rejects foreign documents and drops malformed counts", () => {
		expect(() => parseMarketplaceDownloadCounts("[]")).toThrow();
		expect(() => parseMarketplaceDownloadCounts(JSON.stringify({ schemaVersion: 2, downloads: {} }))).toThrow();
		expect(parseMarketplaceDownloadCounts(body({ a: 3, b: -1, c: "9", d: 1.5 }))).toEqual({ a: 3 });
	});
});
