import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeIndexedDb, frame, installSandboxWorker } from "./cover-worker-fakes";

const DESIGN = "/work/design.vetd";
const RASTER_A = "data:image/jpeg;base64,AAAA";
const RASTER_B = "data:image/jpeg;base64,BBBB";

async function loadCoverModule(): Promise<typeof import("../src/canvas/cover-compose")> {
	vi.resetModules();
	return import("../src/canvas/cover-compose");
}

function seededDb(): FakeIndexedDb {
	return new FakeIndexedDb({
		rasters: { [`${DESIGN}::a`]: RASTER_A, [`${DESIGN}::b`]: RASTER_B, "/work/other.vetd::a": "data:other" },
		covers: {},
	});
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("cover worker", () => {
	it("composes the frames that have bitmaps, decoding one at a time at the size it draws", async () => {
		const probe = installSandboxWorker(seededDb());
		const { composeCover } = await loadCoverModule();
		const cover = await composeCover(DESIGN, [
			frame("a", 0, 0, 1000, 40_000),
			frame("b", 1200, 0, 400, 800),
			frame("missing", 5000, 0, 400, 800),
		]);
		expect(cover).toMatch(/^data:image\/jpeg;base64,/);
		// 没位图的 frame 不进取景：外接矩形是 a、b 两张，长边缩到 2048。
		const scale = 2048 / 40_000;
		expect(probe.canvases).toHaveLength(1);
		expect(probe.canvases[0]).toMatchObject({ width: Math.round(1600 * scale), height: 2048 });
		expect(probe.decoded).toEqual([
			{ source: RASTER_A, width: Math.round(1000 * scale), height: 2048 },
			{ source: RASTER_B, width: Math.round(400 * scale), height: Math.round(800 * scale) },
		]);
		expect(probe.maxOpenBitmaps).toBe(1);
		expect(probe.canvases[0].draws.map(([x]) => x)).toEqual([0, 1200 * scale]);
		// 合成完就关连接，不挡页面将来的版本升级。
		expect(probe.db.closed).toBe(probe.db.opened);
	});

	it("writes a refreshed cover into the gallery store itself", async () => {
		const probe = installSandboxWorker(seededDb());
		const { refreshCover } = await loadCoverModule();
		refreshCover(DESIGN, [frame("a", 0, 0, 100, 100)]);
		await vi.waitFor(() => expect(probe.db.stores?.get("covers")?.get(DESIGN)).toMatch(/^data:image\/jpeg;base64,/));
		expect(probe.db.closed).toBe(probe.db.opened);
	});

	it("runs overlapping requests one after another", async () => {
		const probe = installSandboxWorker(seededDb());
		const { composeCover } = await loadCoverModule();
		const results = await Promise.all([
			composeCover(DESIGN, [frame("a", 0, 0, 100, 100), frame("b", 200, 0, 100, 100)]),
			composeCover(DESIGN, [frame("a", 0, 0, 100, 100), frame("b", 200, 0, 100, 100)]),
		]);
		expect(results.every((result) => result?.startsWith("data:image/jpeg"))).toBe(true);
		expect(probe.decoded).toHaveLength(4);
		expect(probe.maxOpenBitmaps).toBe(1);
	});

	it("stops before the next bitmap once the caller leaves", async () => {
		const probe = installSandboxWorker(seededDb());
		let release!: () => void;
		probe.decodeGate = new Promise((resolve) => {
			release = resolve;
		});
		const { composeCover } = await loadCoverModule();
		const controller = new AbortController();
		const pending = composeCover(DESIGN, [frame("a", 0, 0, 100, 100), frame("b", 200, 0, 100, 100)], controller.signal);
		await vi.waitFor(() => expect(probe.decoded).toHaveLength(1));
		controller.abort();
		expect(await pending).toBeNull();
		probe.decodeGate = null;
		release();
		// 下一次合成能拿到结果，说明被取消的那次已经让出了 Worker，且没多解第二张。
		expect(await composeCover(DESIGN, [frame("a", 0, 0, 100, 100)])).toMatch(/^data:image\/jpeg/);
		expect(probe.decoded.map((entry) => entry.source)).toEqual([RASTER_A, RASTER_A]);
	});

	it("lets the page upgrade the database mid-composition", async () => {
		const probe = installSandboxWorker(seededDb());
		let release!: () => void;
		probe.decodeGate = new Promise((resolve) => {
			release = resolve;
		});
		const { composeCover } = await loadCoverModule();
		const pending = composeCover(DESIGN, [frame("a", 0, 0, 100, 100), frame("b", 200, 0, 100, 100)]);
		await vi.waitFor(() => expect(probe.decoded).toHaveLength(1));
		probe.db.connection?.onversionchange?.();
		expect(probe.db.closed).toBe(1);
		probe.decodeGate = null;
		release();
		expect(await pending).toBeNull();
	});

	it("never creates the database when the canvas has not made one yet", async () => {
		const probe = installSandboxWorker(new FakeIndexedDb(null));
		const { composeCover } = await loadCoverModule();
		expect(await composeCover(DESIGN, [frame("a", 0, 0, 100, 100)])).toBeNull();
		expect(probe.db.stores).toBeNull();
	});

	it("has no cover when none of the frames has a bitmap", async () => {
		const probe = installSandboxWorker(seededDb());
		const { composeCover } = await loadCoverModule();
		expect(await composeCover(DESIGN, [frame("missing", 0, 0, 100, 100)])).toBeNull();
		expect(probe.canvases).toEqual([]);
	});
});
