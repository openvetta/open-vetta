// @vitest-environment jsdom
import { createStore } from "jotai";
import { beforeEach, describe, expect, it } from "vitest";
import {
	archivedSessionPathsAtom,
	pinnedSessionPathsAtom,
	removeArchivedSessionsAtom,
	setSessionArchivedAtom,
} from "./project-atoms";

describe("project-atoms session archives", () => {
	let persisted: Map<string, number>;
	let forgetBatches: string[][];

	beforeEach(() => {
		persisted = new Map();
		forgetBatches = [];
		const toSnapshot = () => ({ archives: Array.from(persisted, ([path, archivedAt]) => ({ path, archivedAt })) });
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: {
				sessionArchives: {
					list: async () => toSnapshot(),
					set: async ({ path, archived }: { path: string; archived: boolean }) => {
						if (archived) persisted.set(path, 99);
						else persisted.delete(path);
						return toSnapshot();
					},
					forget: async (paths: readonly string[]) => {
						forgetBatches.push([...paths]);
						for (const path of paths) persisted.delete(path);
						return toSnapshot();
					},
					onChanged: () => () => {},
				},
			},
		});
	});

	it("optimistically archives, unpins, and reconciles with main snapshot", async () => {
		const store = createStore();
		store.set(pinnedSessionPathsAtom, new Map([["/a.jsonl", 10]]));

		store.set(setSessionArchivedAtom, { path: "/a.jsonl", archived: true });
		expect(store.get(archivedSessionPathsAtom).has("/a.jsonl")).toBe(true);
		expect(store.get(pinnedSessionPathsAtom).has("/a.jsonl")).toBe(false);

		await Promise.resolve();
		expect(store.get(archivedSessionPathsAtom).get("/a.jsonl")).toBe(99);
		expect([...persisted]).toEqual([["/a.jsonl", 99]]);

		store.set(setSessionArchivedAtom, { path: "/a.jsonl", archived: false });
		expect(store.get(archivedSessionPathsAtom).has("/a.jsonl")).toBe(false);
		expect(store.get(pinnedSessionPathsAtom).has("/a.jsonl")).toBe(false);
		await Promise.resolve();
		expect(persisted.size).toBe(0);
	});

	it("forgets deleted archived sessions without unnecessary IPC calls", async () => {
		persisted = new Map([
			["/a.jsonl", 1],
			["/b.jsonl", 2],
		]);
		const store = createStore();
		store.set(archivedSessionPathsAtom, new Map(persisted));

		store.set(removeArchivedSessionsAtom, ["/missing.jsonl"]);
		expect(forgetBatches).toEqual([]);

		store.set(removeArchivedSessionsAtom, ["/a.jsonl"]);
		expect([...store.get(archivedSessionPathsAtom)]).toEqual([["/b.jsonl", 2]]);
		await Promise.resolve();
		expect(forgetBatches).toEqual([["/a.jsonl"]]);
		expect([...persisted]).toEqual([["/b.jsonl", 2]]);
	});
});
