import { beforeEach, describe, expect, it } from "vitest";
import { createModelCatalogSync, type ModelCatalogSync } from "./model-catalog-sync";

interface Harness {
	sync: ModelCatalogSync;
	setNow: (value: number) => void;
	setLoader: (fn: () => Promise<{ providers: Record<string, unknown> }>) => void;
	getLoadCount: () => number;
	getApplied: () => Array<{ providers: Record<string, unknown> }>;
	getErrors: () => unknown[];
}

function createHarness(): Harness {
	let now = 1_000;
	let loadCount = 0;
	let loader: () => Promise<{ providers: Record<string, unknown> }> = async () => ({ providers: {} });
	const applied: Array<{ providers: Record<string, unknown> }> = [];
	const errors: unknown[] = [];

	const sync = createModelCatalogSync({
		now: () => now,
		ttlMs: 60_000,
		errorCooldownMs: 10_000,
		loadLocal: () => {
			loadCount += 1;
			return loader();
		},
		applyLocal: (value) => {
			applied.push(value);
		},
		onError: (error) => {
			errors.push(error);
		},
	});

	return {
		sync,
		setNow: (value) => {
			now = value;
		},
		setLoader: (fn) => {
			loader = fn;
		},
		getLoadCount: () => loadCount,
		getApplied: () => applied,
		getErrors: () => errors,
	};
}

describe("createModelCatalogSync", () => {
	let h: Harness;

	beforeEach(() => {
		h = createHarness();
	});

	it("首次 revalidate 拉取本地目录并写入", async () => {
		await h.sync.revalidate();
		expect(h.getLoadCount()).toBe(1);
		expect(h.getApplied()).toEqual([{ providers: {} }]);
	});

	it("TTL 内的重复 revalidate 不再打接口", async () => {
		await h.sync.revalidate();
		h.setNow(1_000 + 59_999);
		await h.sync.revalidate();
		expect(h.getLoadCount()).toBe(1);
	});

	it("TTL 过期后重新拉取，改动能被看到", async () => {
		await h.sync.revalidate();
		h.setLoader(async () => ({ providers: { local: { models: [{ id: "new-model" }] } } }));
		h.setNow(1_000 + 60_001);
		await h.sync.revalidate();
		expect(h.getLoadCount()).toBe(2);
		expect(h.getApplied().at(-1)).toEqual({ providers: { local: { models: [{ id: "new-model" }] } } });
	});

	it("force 忽略 TTL", async () => {
		await h.sync.revalidate();
		await h.sync.revalidate({ force: true });
		expect(h.getLoadCount()).toBe(2);
	});

	it("并发调用去重为一次请求", async () => {
		let release: (() => void) | undefined;
		h.setLoader(
			() =>
				new Promise<{ providers: Record<string, unknown> }>((resolve) => {
					release = () => resolve({ providers: {} });
				}),
		);
		const first = h.sync.revalidate();
		const second = h.sync.revalidate({ force: true });
		release?.();
		await Promise.all([first, second]);
		expect(h.getLoadCount()).toBe(1);
	});

	it("拉取失败不写入、不刷新新鲜度，冷却后重试", async () => {
		h.setLoader(async () => {
			throw new Error("read failed");
		});
		await h.sync.revalidate();
		expect(h.getApplied()).toEqual([]);
		expect(h.getErrors()).toHaveLength(1);

		// 冷却期内不重试
		h.setNow(1_000 + 9_999);
		await h.sync.revalidate();
		expect(h.getLoadCount()).toBe(1);

		// 冷却结束后重试并成功
		h.setLoader(async () => ({ providers: { local: {} } }));
		h.setNow(1_000 + 10_001);
		await h.sync.revalidate();
		expect(h.getLoadCount()).toBe(2);
		expect(h.getApplied()).toEqual([{ providers: { local: {} } }]);
	});

	it("invalidate 后下一次 revalidate 必定重新拉取", async () => {
		await h.sync.revalidate();
		h.sync.invalidate();
		await h.sync.revalidate();
		expect(h.getLoadCount()).toBe(2);
	});

	it("reset 清空新鲜度记录", async () => {
		await h.sync.revalidate();
		h.sync.reset();
		await h.sync.revalidate();
		expect(h.getLoadCount()).toBe(2);
	});
});
