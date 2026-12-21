// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentProfile } from "@/shared/agent-profiles";
import {
	cachedAgentProfiles,
	loadAgentProfiles,
	resetAgentProfileDirectoryForTest,
	subscribeAgentProfiles,
} from "./agent-profile-directory";

function profile(name: string): AgentProfile {
	return {
		id: "researcher",
		revision: 1,
		name,
		description: "",
		mentionHandle: "researcher",
		blueprintId: "plugin:preset-agent:researcher",
		abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		createdAt: 0,
		updatedAt: 0,
	};
}

function installApi(list: () => Promise<readonly AgentProfile[]>): { notifyChanged: () => void } {
	const listeners = new Set<() => void>();
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			agentProfiles: {
				list,
				onChanged: (listener: () => void) => {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
			},
		},
	});
	return {
		notifyChanged: () => {
			for (const listener of [...listeners]) listener();
		},
	};
}

afterEach(() => resetAgentProfileDirectoryForTest());

describe("agent profile directory", () => {
	it("refetches and republishes when the main process reapplies the plugin presets", async () => {
		let name = "检索员";
		const list = vi.fn(async () => [profile(name)]);
		const { notifyChanged } = installApi(list);
		const seen: Array<string | undefined> = [];
		subscribeAgentProfiles(() => seen.push(cachedAgentProfiles()?.[0]?.name));
		await loadAgentProfiles();
		expect(cachedAgentProfiles()?.[0]?.name).toBe("检索员");

		// 插件热重载不经过渲染进程：不听这条事件，新会话页会一直摆着上一版的智能体。
		name = "Researcher";
		notifyChanged();
		await vi.waitFor(() => expect(cachedAgentProfiles()?.[0]?.name).toBe("Researcher"));
		expect(seen).toEqual(["检索员", "Researcher"]);
	});
});
