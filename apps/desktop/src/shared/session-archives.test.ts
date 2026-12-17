import { describe, expect, it } from "vitest";
import {
	emptySessionArchives,
	parseSessionArchives,
	removeSessionArchives,
	SESSION_ARCHIVES_SCHEMA_VERSION,
	serializeSessionArchives,
	sessionArchivesFromSnapshot,
	setSessionArchived,
	toSessionArchivesSnapshot,
} from "./session-archives";

describe("session-archives", () => {
	it("round-trips serialized archives and drops malformed entries", () => {
		const raw = {
			schemaVersion: SESSION_ARCHIVES_SCHEMA_VERSION,
			archives: [
				{ path: "/a.jsonl", archivedAt: 100 },
				{ path: "   ", archivedAt: 200 },
				{ path: "/bad-time.jsonl", archivedAt: 0 },
				{ path: "/nan.jsonl", archivedAt: Number.NaN },
				null,
				{ path: "/b.jsonl", archivedAt: 250 },
			],
		};
		const parsed = parseSessionArchives(raw);
		expect([...parsed]).toEqual([
			["/a.jsonl", 100],
			["/b.jsonl", 250],
		]);
		expect(parseSessionArchives(serializeSessionArchives(parsed))).toEqual(parsed);
		expect(parseSessionArchives({ schemaVersion: 999, archives: [{ path: "/a.jsonl", archivedAt: 1 }] }).size).toBe(
			0,
		);
	});

	it("keeps archivedAt strictly increasing when archiving multiple sessions quickly", () => {
		const first = setSessionArchived(emptySessionArchives(), { path: "/a.jsonl", archived: true, archivedAt: 5000 });
		const second = setSessionArchived(first, { path: "/b.jsonl", archived: true });
		expect(second.get("/b.jsonl")).toBeGreaterThan(5000);
		const unarchived = setSessionArchived(second, { path: "/a.jsonl", archived: false });
		expect(unarchived.has("/a.jsonl")).toBe(false);
		expect(unarchived.has("/b.jsonl")).toBe(true);
	});

	it("removes specified paths and returns original reference when unchanged", () => {
		const base = new Map([
			["/a.jsonl", 1],
			["/b.jsonl", 2],
		]);
		expect(removeSessionArchives(base, ["/missing.jsonl"])).toBe(base);
		const reduced = removeSessionArchives(base, ["/a.jsonl"]);
		expect([...reduced]).toEqual([["/b.jsonl", 2]]);
	});

	it("converts snapshots safely", () => {
		expect(sessionArchivesFromSnapshot(undefined).size).toBe(0);
		const map = new Map([["/x.jsonl", 42]]);
		expect(sessionArchivesFromSnapshot(toSessionArchivesSnapshot(map))).toEqual(map);
	});
});
