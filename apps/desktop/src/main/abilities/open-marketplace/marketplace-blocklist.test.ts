import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketplaceBlockEntry } from "../../../preload/api-types/abilities";

const testHome = vi.hoisted(() => ({ path: "" }));
vi.mock("@vetta/action-rpc", () => ({ getVettaHomePath: () => testHome.path }));

const SOURCE = "vetta-community";

/** The real ledger file; only the plugin registry is reduced to its enabled flags. */
async function setup() {
	vi.resetModules();
	const ledger = await import("../ability-ledger");
	const { applyMarketplaceBlockList } = await import("./marketplace-blocklist");
	const enabled = new Set<string>();
	return {
		enabled,
		isBlocked: ledger.isPluginBlocked,
		install(id: string, version: string, sourceId = SOURCE) {
			mkdirSync(join(testHome.path, "plugins", id), { recursive: true });
			ledger.recordAbilityInstall("plugin", id, version, {
				origin: {
					kind: "github-marketplace",
					sourceId,
					marketplace: sourceId,
					marketplaceVersion: "1",
					repository: "https://github.com/example/index",
				},
			});
			enabled.add(id);
		},
		sync(blocked: MarketplaceBlockEntry[]) {
			applyMarketplaceBlockList(SOURCE, blocked, {
				readLedger: ledger.readAbilityLedger,
				setBlock: ledger.setPluginLedgerBlock,
				isEnabled: (id) => enabled.has(id),
				disable: (id) => enabled.delete(id),
			});
		},
	};
}

beforeEach(() => {
	testHome.path = mkdtempSync(join(tmpdir(), "vetta-blocklist-"));
});

afterEach(() => {
	rmSync(testHome.path, { recursive: true, force: true });
});

describe("applyMarketplaceBlockList", () => {
	it("turns off the blocked version, and only the copy installed from that index", async () => {
		const context = await setup();
		context.install("demo", "1.0.0");
		context.install("newer", "1.0.1");
		context.install("elsewhere", "1.0.0", "other");
		context.sync([
			{ slug: "demo", versions: ["1.0.0"] },
			{ slug: "newer", versions: ["1.0.0"] },
			{ slug: "elsewhere" },
		]);
		expect([...context.enabled]).toEqual(["newer", "elsewhere"]);
		expect(["demo", "newer", "elsewhere"].map(context.isBlocked)).toEqual([true, false, false]);
	});

	it("survives reinstalling the same version and ends with an update", async () => {
		const context = await setup();
		context.install("demo", "1.0.0");
		context.sync([{ slug: "demo", versions: ["1.0.0"] }]);
		context.install("demo", "1.0.0");
		expect(context.isBlocked("demo")).toBe(true);
		context.install("demo", "1.0.1");
		expect(context.isBlocked("demo")).toBe(false);
	});

	it("does not follow the plugin to another source", async () => {
		const context = await setup();
		context.install("demo", "1.0.0");
		context.sync([{ slug: "demo" }]);
		context.install("demo", "1.0.0", "other");
		expect(context.isBlocked("demo")).toBe(false);
	});

	it("keeps a plugin off after its block is lifted", async () => {
		const context = await setup();
		context.install("demo", "1.0.0");
		context.sync([{ slug: "demo" }]);
		context.sync([]);
		expect(context.isBlocked("demo")).toBe(false);
		expect(context.enabled.size).toBe(0);
	});
});
