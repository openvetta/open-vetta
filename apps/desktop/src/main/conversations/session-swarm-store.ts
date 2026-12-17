import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { atomicWriteJSONAsync } from "@vetta/toolkit/atomic-write";

/**
 * Which sessions were created with the swarm experiment on: the switch only reaches sessions
 * created after it changes, so a resumed session reads its own record, never the current switch.
 * Kept beside the session files like agent-modes.json, so it goes when the session directory goes.
 * Only sessions created with the experiment on are listed; a missing entry means off.
 */
const STORE_FILE_NAME = "swarm-sessions.json";

function storePathFor(sessionPath: string): string {
	return join(dirname(sessionPath), STORE_FILE_NAME);
}

function sessionKey(sessionPath: string): string {
	return basename(sessionPath).replace(/\.jsonl$/i, "");
}

async function readStore(storePath: string): Promise<Record<string, true>> {
	try {
		const raw: unknown = JSON.parse(await readFile(storePath, "utf8"));
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
		const result: Record<string, true> = {};
		for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
			if (value === true) result[key] = true;
		}
		return result;
	} catch {
		return {};
	}
}

export async function readSessionSwarm(sessionPath: string): Promise<boolean> {
	return (await readStore(storePathFor(sessionPath)))[sessionKey(sessionPath)] === true;
}

/** One store holds every session in the directory, so writes to it run one at a time within this process. */
const writeTails = new Map<string, Promise<unknown>>();

/** Records that the session was created with the swarm on. Never cleared: the choice is part of the session. */
export async function recordSessionSwarm(sessionPath: string): Promise<void> {
	const storePath = storePathFor(sessionPath);
	const key = sessionKey(sessionPath);
	const write = (writeTails.get(storePath) ?? Promise.resolve()).then(async () => {
		const store = await readStore(storePath);
		if (store[key]) return;
		await atomicWriteJSONAsync(storePath, { ...store, [key]: true });
	});
	const tail = write.catch(() => undefined);
	writeTails.set(storePath, tail);
	void tail.then(() => {
		if (writeTails.get(storePath) === tail) writeTails.delete(storePath);
	});
	await write;
}
