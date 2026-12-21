/**
 * Test helper for resolving API keys from ~/.pi/agent/auth.json
 */

import { existsSync, readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

const AUTH_PATH = join(homedir(), ".pi", "agent", "auth.json");

type ApiKeyCredential = {
	type: "api_key";
	key: string;
};

type AuthStorage = Record<string, ApiKeyCredential | { type: string }>;

function loadAuthStorage(): AuthStorage {
	if (!existsSync(AUTH_PATH)) {
		return {};
	}
	try {
		const content = readFileSync(AUTH_PATH, "utf-8");
		return JSON.parse(content) as AuthStorage;
	} catch {
		return {};
	}
}

/**
 * Resolve API key for a provider from ~/.pi/agent/auth.json.
 */
export async function resolveApiKey(provider: string): Promise<string | undefined> {
	const storage = loadAuthStorage();
	const entry = storage[provider];

	if (!entry || entry.type !== "api_key") return undefined;
	return (entry as ApiKeyCredential).key;
}
