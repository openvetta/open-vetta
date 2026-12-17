import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	archiveSession,
	forgetSessionArchives,
	listSessionArchives,
	onSessionArchivesChanged,
	resetSessionArchivesCache,
} from "./session-archives-store.js";
import { listSessionPins, pinSession, resetSessionPinsCache } from "./session-pins-store.js";

describe("session-archives-store", () => {
	let dir: string;
	let archivesPath: string;
	let pinsPath: string;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "vetta-session-archives-"));
		archivesPath = join(dir, "session-archives.json");
		pinsPath = join(dir, "session-pins.json");
		resetSessionArchivesCache();
		resetSessionPinsCache();
	});

	afterEach(() => {
		resetSessionArchivesCache();
		resetSessionPinsCache();
		rmSync(dir, { recursive: true, force: true });
	});

	it("persists archive state across cache resets and notifies listeners", () => {
		const observedPaths: string[][] = [];
		const unsubscribe = onSessionArchivesChanged((archives) => {
			observedPaths.push([...archives.keys()]);
		});
		try {
			expect(listSessionArchives(archivesPath).size).toBe(0);
			archiveSession({ path: "/s1.jsonl", archived: true }, { filePath: archivesPath, unpin: () => {} });
			expect(observedPaths).toEqual([["/s1.jsonl"]]);

			resetSessionArchivesCache();
			const reloaded = listSessionArchives(archivesPath);
			expect(reloaded.has("/s1.jsonl")).toBe(true);

			// Unarchiving a non-archived session is a no-op and does not broadcast.
			archiveSession({ path: "/missing.jsonl", archived: false }, { filePath: archivesPath, unpin: () => {} });
			expect(observedPaths).toEqual([["/s1.jsonl"]]);

			forgetSessionArchives(["/s1.jsonl"], archivesPath);
			expect(listSessionArchives(archivesPath).size).toBe(0);
			expect(observedPaths).toEqual([["/s1.jsonl"], []]);
		} finally {
			unsubscribe();
		}
	});

	it("unpins a pinned session on archive and does not re-pin on unarchive", () => {
		pinSession({ path: "/s1.jsonl", pinned: true }, pinsPath);
		expect(listSessionPins(pinsPath).has("/s1.jsonl")).toBe(true);

		archiveSession(
			{ path: "/s1.jsonl", archived: true },
			{ filePath: archivesPath, unpin: (path) => void pinSession({ path, pinned: false }, pinsPath) },
		);
		expect(listSessionArchives(archivesPath).has("/s1.jsonl")).toBe(true);
		expect(listSessionPins(pinsPath).has("/s1.jsonl")).toBe(false);

		archiveSession(
			{ path: "/s1.jsonl", archived: false },
			{ filePath: archivesPath, unpin: (path) => void pinSession({ path, pinned: false }, pinsPath) },
		);
		expect(listSessionArchives(archivesPath).has("/s1.jsonl")).toBe(false);
		expect(listSessionPins(pinsPath).has("/s1.jsonl")).toBe(false);
	});
});
