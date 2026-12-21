import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { describe, expect, it } from "vitest";
import {
	CodingAgentToolDisclosureRuntime,
	type CodingAgentToolDisclosureRuntimeOptions,
} from "../../../src/features/tool-disclosure/index.js";
import { buildSystemPrompt } from "../../../src/model-context/index.js";

const SCOPE = { mode: "scope", scope: "cli" } as const;

describe("progressive tool disclosure", () => {
	it("sends always-loaded and Session tools in full and lists everything else for tool_search", () => {
		const eligible = toolMap([
			tool("team_send_message"),
			tool("read", { modelOrder: 100 }),
			tool("create_goal", { modelOrder: 2150 }),
			tool("render_chart"),
			tool("mcp_docs_lookup"),
			tool("bash", { modelOrder: 200 }),
		]);
		const disclosure = runtime({
			sessionToolNames: ["team_send_message"],
			readPluginTools: () => [{ name: "render_chart", pluginId: "chart-renderer" }],
		});

		const partition = disclosure.partition({ activation: SCOPE, eligible });

		expect(listedInSendOrder(partition.listed)).toEqual(["read", "bash", "tool_search", "team_send_message"]);
		expect(partition.index.map(({ name }) => name)).toEqual(["create_goal", "render_chart", "mcp_docs_lookup"]);
		expect(disclosure.selectActiveToolNames({ activation: SCOPE, eligibleNames: [...eligible.keys()] })).toEqual([
			"team_send_message",
			"read",
			"bash",
			"tool_search",
		]);
	});

	it("keeps tools loaded in this context window out of the listed tools, runnable and in load order", () => {
		const eligible = toolMap([
			tool("read", { modelOrder: 100 }),
			tool("get_goal", { modelOrder: 2125 }),
			tool("create_goal", { modelOrder: 2150 }),
			tool("mcp_docs_lookup"),
		]);
		const disclosure = runtime();
		const before = disclosure.partition({ activation: SCOPE, eligible });

		disclosure.activate(["mcp_docs_lookup"], { kind: "call" });
		disclosure.activate(["create_goal", "mcp_docs_lookup"], { kind: "call" });
		const after = disclosure.partition({ activation: SCOPE, eligible });

		expect(listedInSendOrder(after.listed)).toEqual(listedInSendOrder(before.listed));
		expect(listedInSendOrder(after.listed)).toEqual(["read", "tool_search"]);
		expect([...after.late.keys()]).toEqual(["mcp_docs_lookup", "create_goal"]);
		expect([...after.unlisted.keys()]).toEqual(["get_goal"]);
		expect(after.index).toEqual(before.index);
		expect(after.proxy?.definition).toEqual(before.proxy?.definition);
		// The state shows what the model can call, so a tool loaded this window counts even though no request lists it.
		expect(disclosure.selectActiveToolNames({ activation: SCOPE, eligibleNames: [...eligible.keys()] })).toEqual([
			"read",
			"tool_search",
			"mcp_docs_lookup",
			"create_goal",
		]);
	});

	it("renders the same system prompt before and after a load, and says loaded tools go through call_tool", () => {
		const eligible = toolMap([tool("read", { modelOrder: 100 }), tool("create_goal", { modelOrder: 2150 })]);
		const disclosure = runtime();
		const render = () =>
			buildSystemPrompt({
				selectedTools: ["read", "tool_search"],
				toolIndex: disclosure.partition({ activation: SCOPE, eligible }).index,
			});

		const before = render();
		disclosure.activate(["create_goal"], { kind: "search", query: "goal" });

		expect(render()).toBe(before);
		expect(before).toContain("# Deferred tools");
		expect(before).toContain("call_tool");
		expect(before).not.toContain("join");
	});

	it("declares the call_tool proxy whenever tools are deferred, before anything is loaded", () => {
		const eligible = toolMap([tool("read", { modelOrder: 100 }), tool("mcp_docs_lookup")]);

		const partition = runtime().partition({ activation: SCOPE, eligible });

		expect(partition.proxy?.definition.name).toBe("call_tool");
		expect(partition.proxy?.fallback.name).toBe("call_tool");
	});

	it("declares no proxy when nothing is deferred", () => {
		const partition = runtime().partition({
			activation: SCOPE,
			eligible: toolMap([tool("read", { modelOrder: 100 })]),
		});

		expect(partition.proxy).toBeUndefined();
		expect(partition.late.size).toBe(0);
	});

	it("holds back a stand-in for each deferred tool not loaded yet that loads it instead of running it", async () => {
		let realRuns = 0;
		const eligible = toolMap([
			tool("read", { modelOrder: 100 }),
			tool("create_goal", {
				inputSchema: { type: "object", properties: { objective: { type: "string" } }, required: ["objective"] },
				async execute() {
					realRuns += 1;
					return { content: [] };
				},
			}),
			tool("get_goal"),
		]);
		const disclosure = runtime();
		disclosure.activate(["get_goal"], { kind: "call" });

		const stub = disclosure.partition({ activation: SCOPE, eligible }).unlisted;
		expect([...stub.keys()]).toEqual(["create_goal"]);
		const result = await stub.get("create_goal")?.execute({
			sessionId: "session",
			turnId: "turn",
			toolCallId: "call",
			input: { anything: true },
			signal: new AbortController().signal,
		});

		expect(realRuns).toBe(0);
		expect(result).toMatchObject({ isError: true, details: { kind: "tool_not_loaded", toolName: "create_goal" } });
		expect(text(result)).toContain("call_tool");
		expect(disclosure.readLedger().sequence).toEqual(["get_goal", "create_goal"]);
		const after = disclosure.partition({ activation: SCOPE, eligible });
		expect(after.unlisted.size).toBe(0);
		expect([...after.late.keys()]).toEqual(["get_goal", "create_goal"]);
	});

	it("sends every eligible tool as is for an explicit tool list or the full mode", () => {
		const eligible = toolMap([tool("read", { modelOrder: 100 }), tool("create_goal"), tool("mcp_docs_lookup")]);

		const explicit = runtime().partition({
			activation: { mode: "explicit", toolNames: ["read", "create_goal", "mcp_docs_lookup"] },
			eligible,
		});
		const full = runtime({ readConfiguredMode: () => "full" }).partition({ activation: SCOPE, eligible });

		for (const partition of [explicit, full]) {
			expect(partition.listed).toBe(eligible);
			expect(partition.unlisted.size).toBe(0);
			expect(partition.index).toEqual([]);
		}
	});

	it("renders a deterministic index whatever order tools were contributed in", () => {
		const tools = [
			tool("mcp_zeta_ping", { description: "Ping." }),
			tool("vetd_status", { description: "Report canvas status." }),
			tool("dispatch_workflows", {
				description:
					"Dispatch N costly parallel workflow subagents only when a very complex request contains multiple\nunrelated, independently complex workflows. Each runs alone.\n\nSecond paragraph.",
				inputSchema: {
					type: "object",
					properties: { note: {}, workflows: {}, a: {}, b: {}, c: {}, d: {} },
					required: ["d", "workflows", "a", "b", "c", "missing"],
				},
			}),
			tool("create_goal", {
				description: "Create a goal.",
				inputSchema: { type: "object", properties: { objective: {} }, required: ["objective"] },
			}),
			tool("lint_fix", { description: "Fix lint." }),
			...Array.from({ length: 13 }, (_, index) => tool(`mcp_alpha_t${String(index).padStart(2, "0")}`)),
		];
		const options = (order: readonly RuntimeToolDefinition[]): CodingAgentToolDisclosureRuntimeOptions => ({
			readMcpCatalog: () =>
				order.filter(({ name }) => name.startsWith("mcp_")).map(({ name }) => ({ name, description: "" })),
			readPluginTools: () => [{ name: "vetd_status", pluginId: "vetta-ui-design" }],
			isExtensionTool: (name) => name === "lint_fix",
		});
		const render = (order: readonly RuntimeToolDefinition[]) =>
			buildSystemPrompt({
				selectedTools: ["read"],
				toolIndex: runtime(options(order)).partition({ activation: SCOPE, eligible: toolMap(order) }).index,
			});

		const prompt = render(tools);

		expect(render([...tools].reverse())).toBe(prompt);
		const block = prompt.slice(prompt.indexOf("# Deferred tools"), prompt.indexOf("\n\nGuidelines:"));
		expect(block.split("\n").slice(4)).toEqual([
			"## Built-in",
			"- create_goal(objective): Create a goal.",
			"- dispatch_workflows(workflows, a, b, c, …): Dispatch N costly parallel workflow subagents only when a very complex request contains multiple unrelated,…",
			"## Extension",
			"- lint_fix: Fix lint.",
			"## Plugin vetta-ui-design",
			"- vetd_status: Report canvas status.",
			"## MCP alpha (13 tools)",
			Array.from({ length: 13 }, (_, index) => `mcp_alpha_t${String(index).padStart(2, "0")}`).join(", "),
			"## MCP zeta",
			"- mcp_zeta_ping: Ping.",
		]);
		expect(prompt).not.toContain("MCP (Model Context Protocol) tools");
	});
});

function runtime(options: Partial<CodingAgentToolDisclosureRuntimeOptions> = {}): CodingAgentToolDisclosureRuntime {
	return new CodingAgentToolDisclosureRuntime({ readMcpCatalog: () => [], ...options });
}

/** The order the kernel sends tools in: by `modelOrder`, unordered last in map order. */
function listedInSendOrder(listed: ReadonlyMap<string, RuntimeToolDefinition>): string[] {
	return [...listed.values()]
		.map((entry, index) => ({ entry, index }))
		.sort(
			(left, right) =>
				(left.entry.modelOrder ?? Number.MAX_SAFE_INTEGER) - (right.entry.modelOrder ?? Number.MAX_SAFE_INTEGER) ||
				left.index - right.index,
		)
		.map(({ entry }) => entry.name);
}

function text(result: { readonly content: readonly unknown[] } | undefined): string {
	return ((result?.content[0] as { text?: string } | undefined)?.text ?? "").toString();
}

function toolMap(tools: readonly RuntimeToolDefinition[]): ReadonlyMap<string, RuntimeToolDefinition> {
	return new Map(tools.map((entry) => [entry.name, entry]));
}

function tool(name: string, overrides: Partial<RuntimeToolDefinition> = {}): RuntimeToolDefinition {
	return {
		name,
		label: name,
		description: `${name} tool`,
		inputSchema: { type: "object" },
		async execute() {
			return { content: [] };
		},
		...overrides,
	};
}
