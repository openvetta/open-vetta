import type { Api, Message, Model } from "@vetta/ai";
import type { RuntimeSession } from "@vetta/runtime-core";
import type { McpRuntimeToolView } from "@vetta/runtime-mcp";
import { describe, expect, it, vi } from "vitest";
import {
	type CodingAgentChildSessionParent,
	type CodingAgentSubagentChildCompositionRequest,
	type CodingAgentSubagentChildSessionOptions,
	openCodingAgentChildSession,
} from "../../src/composition/subagent/child-session.js";

describe("openCodingAgentChildSession", () => {
	it("runs the child in a caller-owned directory that disposing the handle never releases", async () => {
		const fixture = parentFixture();

		const handle = await openCodingAgentChildSession(fixture.parent, {
			operation: "create",
			requester: { kind: "swarm-worker", name: "worker" },
			sessionId: "worker-a",
			profile: { systemPromptAddon: "You are a worker." },
			cwd: "C:\\worktrees\\worker-a",
			todo: { onItemsChanged() {} },
			backgroundNotifications: "append",
		});
		await handle.dispose();

		expect(fixture.compositionRequests[0]).toMatchObject({
			cwd: "C:\\worktrees\\worker-a",
			conversationDir: "C:\\conversations\\.subagents\\parent",
		});
		expect(fixture.sessionOptions[0]).toMatchObject({
			sessionId: "worker-a",
			cwd: "C:\\worktrees\\worker-a",
			executionMode: "sandbox",
			systemPromptAddon: "You are a worker.",
			backgroundNotifications: "append",
		});
		expect(fixture.compositionDisposals).toBe(1);
	});

	it("resumes a child in the directory of its transcript and releases a caller lease after disposal", async () => {
		const fixture = parentFixture();
		const order: string[] = [];
		fixture.onDispose(() => order.push("composition"));

		const handle = await openCodingAgentChildSession(fixture.parent, {
			operation: "resume",
			requester: { kind: "swarm-worker", name: "worker" },
			sessionId: "worker-b",
			sessionFile: "C:\\elsewhere\\worker-b.conversation.jsonl",
			profile: { systemPromptAddon: "You are a worker." },
			cwd: "C:\\workspace",
			todo: { onItemsChanged() {} },
			releaseWorkspace: () => {
				order.push("workspace");
			},
		});
		expect(order).toEqual([]);
		await handle.dispose();

		expect(fixture.compositionRequests[0]?.conversationDir).toBe("C:\\elsewhere");
		expect(fixture.resumed).toEqual(["worker-b"]);
		expect(order).toEqual(["composition", "workspace"]);
	});

	it("gives a child under an MCP allow list only the tools of those servers", async () => {
		const tool = (name: string, serverName?: string) => ({
			tool: { name } as McpRuntimeToolView["tools"][number]["tool"],
			fingerprint: name,
			...(serverName ? { serverName } : {}),
		});
		const fixture = parentFixture({
			tools: [tool("mcp_docs_search", "docs"), tool("mcp_tracker_file", "tracker"), tool("mcp_legacy")],
		});

		await openCodingAgentChildSession(fixture.parent, {
			operation: "create",
			requester: { kind: "swarm-worker", name: "worker" },
			sessionId: "worker-c",
			profile: { systemPromptAddon: "You are a worker.", mcpPolicy: { mode: "allow", serverNames: ["docs"] } },
			cwd: "C:workspace",
			todo: { onItemsChanged() {} },
		});

		expect(fixture.compositionRequests[0]?.inheritedMcpView.tools.map(({ tool }) => tool.name)).toEqual([
			"mcp_docs_search",
		]);
	});
});

function parentFixture(mcpView: McpRuntimeToolView = { tools: [] }) {
	const compositionRequests: CodingAgentSubagentChildCompositionRequest[] = [];
	const sessionOptions: CodingAgentSubagentChildSessionOptions[] = [];
	const resumed: string[] = [];
	let compositionDisposals = 0;
	let disposeListener = () => {};
	const parent: CodingAgentChildSessionParent = {
		scenario: "cli",
		readParentSessionId: () => "parent",
		readParentSessionPath: () => "C:\\conversations\\parent.conversation.jsonl",
		readModel: () => MODEL,
		readThinkingLevel: () => "off",
		readInheritedMcpView: async () => mcpView,
		readParentToolActivation: () => ({ mode: "scope", scope: "cli" }),
		readParentExecution: () => ({ mode: "sandbox" }),
		createChildComposition: async (request) => {
			compositionRequests.push(request);
			return {
				createSession: async (options) => {
					sessionOptions.push(options);
					return childSession(options.sessionId);
				},
				resumeSession: async (options) => {
					resumed.push(options.sessionId);
					return childSession(options.sessionId);
				},
				appendSessionContext() {},
				async deliverSessionContext() {},
				async steerSession() {
					return false;
				},
				async stopSessionProcesses() {},
				dispose: vi.fn(async () => {
					compositionDisposals += 1;
					disposeListener();
				}),
			};
		},
	};
	return {
		parent,
		compositionRequests,
		sessionOptions,
		resumed,
		get compositionDisposals() {
			return compositionDisposals;
		},
		onDispose(listener: () => void) {
			disposeListener = listener;
		},
	};
}

function childSession(sessionId: string): RuntimeSession {
	return {
		sessionId,
		sessionPath: `C:\\conversations\\.subagents\\parent\\${sessionId}.conversation.jsonl`,
		prompt: async () => {},
		abort: async () => {},
		readState: () => ({ isStreaming: false }),
		readMessages: (): readonly Message[] => [],
		dispose: async () => {},
		subscribe: () => () => {},
	} as unknown as RuntimeSession;
}

const MODEL: Model<Api> = {
	id: "child-model",
	name: "Child Model",
	api: "openai-responses",
	provider: "test",
	baseUrl: "https://example.test",
	reasoning: true,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 8_000,
	maxTokens: 1_000,
};
