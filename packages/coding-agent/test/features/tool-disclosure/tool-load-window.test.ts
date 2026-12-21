import {
	type ConversationDocument,
	type ConversationDocumentEntry,
	createSeededConversationDocument,
} from "@vetta/runtime-core/conversation";
import type { RuntimeToolDefinition, RuntimeToolResult } from "@vetta/runtime-core/kernel";
import { describe, expect, it } from "vitest";
import { replayToolActivations } from "../../../src/features/tool-disclosure/activation-entry.js";
import { CodingAgentToolDisclosureRuntime } from "../../../src/features/tool-disclosure/index.js";

const SCOPE = { mode: "scope", scope: "cli" } as const;
const signal = new AbortController().signal;

describe("tool loading window", () => {
	it("makes tools loaded since the last compaction late and lists the ones loaded before it", () => {
		const document = documentOf([
			activation("a1", ["mcp_docs_lookup"]),
			activation("a2", ["mcp_notes_jot"]),
			compaction("c1"),
			activation("a3", ["mcp_docs_index"]),
		]);

		const { ledger, compactionId } = replayToolActivations(document);

		expect(ledger.sequence).toEqual(["mcp_docs_lookup", "mcp_notes_jot", "mcp_docs_index"]);
		expect(ledger.isLate("mcp_docs_lookup")).toBe(false);
		expect(ledger.isLate("mcp_notes_jot")).toBe(false);
		expect(ledger.isLate("mcp_docs_index")).toBe(true);
		expect(ledger.isLate("not_loaded")).toBe(false);
		expect(compactionId).toBe("c1");
	});

	it("treats everything as late before any compaction, and tools an inheriting Session received as listed", () => {
		const fresh = replayToolActivations(documentOf([activation("a1", ["mcp_docs_lookup"])])).ledger;
		const inherited = replayToolActivations(
			documentOf([
				activation("a1", ["mcp_docs_lookup"], { kind: "inherited", parentSessionId: "parent" }),
				activation("a2", ["mcp_notes_jot"]),
			]),
		).ledger;

		expect(fresh.isLate("mcp_docs_lookup")).toBe(true);
		expect(inherited.isLate("mcp_docs_lookup")).toBe(false);
		expect(inherited.isLate("mcp_notes_jot")).toBe(true);
	});

	it("ignores activations on an abandoned branch", () => {
		const document = createSeededConversationDocument(
			{ sessionId: "s", createdAt: 1 },
			[
				activation("a1", ["mcp_docs_lookup"]),
				{ ...compaction("c-abandoned"), parentId: "a1" },
				{ ...activation("a2", ["mcp_notes_jot"]), parentId: "a1" },
			],
			"a2",
		);

		const { ledger, compactionId } = replayToolActivations(document);

		expect(ledger.sequence).toEqual(["mcp_docs_lookup", "mcp_notes_jot"]);
		expect(ledger.isLate("mcp_docs_lookup")).toBe(true);
		expect(compactionId).toBeUndefined();
	});

	it("lists a resumed Session's earlier loads only after a compaction and keeps the request tools stable", async () => {
		const eligible = catalog();
		const live = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		await live.initialize(documentOf([]), { appendCustomEntry: async () => {} });
		live.partition({ activation: SCOPE, eligible });
		const before = listed(live.partition({ activation: SCOPE, eligible }));
		live.activate(["mcp_docs_lookup"], { kind: "call" });
		const afterLoad = listed(live.partition({ activation: SCOPE, eligible }));

		// A compaction on the active branch folds the loaded tool into the request's tool list.
		live.onDocumentChanged(documentOf([activation("a1", ["mcp_docs_lookup"]), compaction("c1")]));
		const afterCompaction = listed(live.partition({ activation: SCOPE, eligible }));

		expect(afterLoad).toEqual(before);
		expect(afterCompaction).toEqual([...before, "mcp_docs_lookup"]);

		const resumed = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		await resumed.initialize(documentOf([activation("a1", ["mcp_docs_lookup"]), compaction("c1")]), {
			appendCustomEntry: async () => {},
		});
		expect(listed(resumed.partition({ activation: SCOPE, eligible }))).toEqual(afterCompaction);
		const resumedWithoutCompaction = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		await resumedWithoutCompaction.initialize(documentOf([activation("a1", ["mcp_docs_lookup"])]), {
			appendCustomEntry: async () => {},
		});
		expect(listed(resumedWithoutCompaction.partition({ activation: SCOPE, eligible }))).toEqual(before);
	});

	it("lists tools a child Session inherited from its first request on, without announcing them", async () => {
		const written: unknown[] = [];
		const child = new CodingAgentToolDisclosureRuntime({
			readMcpCatalog: mcpCatalog,
			initialActivations: { toolNames: ["mcp_docs_lookup"], parentSessionId: "parent" },
		});
		await child.initialize(documentOf([]), {
			appendCustomEntry: async (entry) => {
				written.push(entry);
			},
		});
		await child.flush();

		const partition = child.partition({ activation: SCOPE, eligible: catalog() });

		expect(listed(partition)).toContain("mcp_docs_lookup");
		expect(partition.late.size).toBe(0);
		expect(child.takeAnnouncement()).toBeUndefined();
		expect(written).toMatchObject([
			{ data: { toolNames: ["mcp_docs_lookup"], source: { kind: "inherited", parentSessionId: "parent" } } },
		]);
	});
});

describe("tool load announcements", () => {
	it("hands the definition of a loaded tool to the next result once, with name, description and schema", () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		const eligible = catalog();
		disclosure.partition({ activation: SCOPE, eligible });

		disclosure.activate(["mcp_docs_lookup", "mcp_notes_jot"], { kind: "call" });
		const first = disclosure.takeAnnouncement();

		expect(first).toContain("Call each tool through call_tool by its exact name");
		expect(first).toContain(
			`## mcp_docs_lookup\nLook up a value.\nInput schema: ${JSON.stringify(eligible.get("mcp_docs_lookup")?.inputSchema)}`,
		);
		expect(first).toContain("## mcp_notes_jot");
		expect(disclosure.takeAnnouncement()).toBeUndefined();
	});

	it("renders the same text for the same definitions so it replays byte for byte", () => {
		const render = () => {
			const disclosure = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
			disclosure.partition({ activation: SCOPE, eligible: catalog() });
			disclosure.activate(["mcp_docs_lookup"], { kind: "call" });
			return disclosure.takeAnnouncement();
		};

		expect(render()).toBe(render());
	});

	it("appends the announcement to the result of any tool of the frame, including the one that loaded", async () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		const eligible = catalog();
		const partition = disclosure.partition({ activation: SCOPE, eligible });
		const wrapped = disclosure.withLoadAnnouncements(
			new Map([...partition.listed, ...partition.unlisted, ["read", eligible.get("read") as RuntimeToolDefinition]]),
			eligible,
		);

		const searched = await wrapped.get("tool_search")?.execute(call({ query: "select:mcp_docs_lookup" }));
		const readResult = await wrapped.get("read")?.execute(call({}));

		expect(textOf(searched)).toContain("Loaded 1 tool(s)");
		expect(textOf(searched)).toContain("## mcp_docs_lookup");
		// Already delivered with the tool_search result.
		expect(textOf(readResult)).toBe("file contents");

		disclosure.activate(["mcp_notes_jot"], { kind: "goal", goalId: "g1" });
		const laterRead = await wrapped.get("read")?.execute(call({}));
		expect(textOf(laterRead)).toContain("file contents");
		expect(textOf(laterRead)).toContain("## mcp_notes_jot");
	});

	it("announces the tool a stub loads in the stub's own result, and runs nothing", async () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		const eligible = catalog();
		const partition = disclosure.partition({ activation: SCOPE, eligible });
		const wrapped = disclosure.withLoadAnnouncements(partition.unlisted, eligible);

		const result = await wrapped.get("mcp_docs_lookup")?.execute(call({ query: "x" }));

		expect(result?.isError).toBe(true);
		expect(textOf(result)).toContain("mcp_docs_lookup was not loaded, so this call did not run");
		expect(textOf(result)).toContain("through call_tool");
		expect(textOf(result)).toContain("## mcp_docs_lookup\nLook up a value.");
		expect(disclosure.partition({ activation: SCOPE, eligible }).late.has("mcp_docs_lookup")).toBe(true);
	});

	it("shows a late tool's definition again when the model selects it again, and not a listed one", async () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		const eligible = catalog();
		const partition = disclosure.partition({ activation: SCOPE, eligible });
		disclosure.activate(["mcp_docs_lookup"], { kind: "call" });
		disclosure.takeAnnouncement();

		const again = await partition.listed.get("tool_search")?.execute(call({ query: "select:mcp_docs_lookup" }));
		const delivered = disclosure.takeAnnouncement();

		expect(textOf(again)).toContain("Already loaded; their definitions follow again: mcp_docs_lookup");
		expect(delivered).toContain("## mcp_docs_lookup");
	});

	it("keeps a definition pending until a call can run the tool, and drops it once a compaction lists it", async () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		const eligible = catalog();
		disclosure.partition({ activation: SCOPE, eligible });
		disclosure.activate(["mcp_docs_lookup", "mcp_notes_jot"], { kind: "call" });

		// A call whose tools cannot run the notes tool right now (a gate hides it) delivers only the docs one.
		const onlyDocs = new Map([["mcp_docs_lookup", eligible.get("mcp_docs_lookup") as RuntimeToolDefinition]]);
		const gated = disclosure.withLoadAnnouncements(onlyDocs, onlyDocs);
		const first = await gated.get("mcp_docs_lookup")?.execute(call({ query: "x" }));
		expect(textOf(first)).toContain("## mcp_docs_lookup");
		expect(textOf(first)).not.toContain("mcp_notes_jot");
		const second = await gated.get("mcp_docs_lookup")?.execute(call({ query: "x" }));
		expect(textOf(second)).toBe("mcp_docs_lookup ran");

		// Once the gate opens, a call that can run it delivers the definition.
		const open = disclosure.withLoadAnnouncements(eligible, eligible);
		expect(textOf(await open.get("read")?.execute(call({})))).toContain("## mcp_notes_jot");

		disclosure.activate(["mcp_docs_index"], { kind: "call" });
		disclosure.onDocumentChanged(
			documentOf([activation("a1", ["mcp_docs_lookup", "mcp_notes_jot", "mcp_docs_index"]), compaction("c1")]),
		);
		expect(disclosure.takeAnnouncement()).toBeUndefined();
	});

	it("takes a definition from the fallback sources only while no model call has offered the tools", () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		disclosure.activate(["mcp_docs_lookup"], { kind: "skill", skill: "docs" });

		expect(disclosure.takeAnnouncement()).toBeUndefined();
		const announcement = disclosure.takeAnnouncement(catalog());

		expect(announcement).toContain("## mcp_docs_lookup\nLook up a value.");
		expect(disclosure.takeAnnouncement(catalog())).toBeUndefined();

		// Once a model call has offered tools, the tools it could run decide what is shown.
		disclosure.partition({ activation: SCOPE, eligible: new Map([["read", tool("read", "Read a file.")]]) });
		disclosure.activate(["mcp_notes_jot"], { kind: "skill", skill: "notes" });
		expect(disclosure.takeAnnouncement(catalog())).toBeUndefined();
	});

	it("loads and announces nothing when the Session lists every tool in full", async () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({
			readMcpCatalog: mcpCatalog,
			readConfiguredMode: () => "full",
		});
		const eligible = catalog();

		const partition = disclosure.partition({ activation: SCOPE, eligible });
		disclosure.activate(["mcp_docs_lookup"], { kind: "call" });

		expect(partition.proxy).toBeUndefined();
		expect(partition.late.size).toBe(0);
		expect([...partition.listed.keys()]).toEqual([...eligible.keys()]);
		expect(disclosure.takeAnnouncement()).toBeUndefined();
	});
});

describe("call_tool fallback", () => {
	it("answers a call it could not decode with how to call a loaded tool", async () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({ readMcpCatalog: mcpCatalog });
		const fallback = disclosure.partition({ activation: SCOPE, eligible: catalog() }).proxy?.fallback;

		const result = await fallback?.execute(call({ arguments: { query: "x" } }));

		expect(result?.isError).toBe(true);
		expect(textOf(result)).toContain('call_tool({ "name": "<tool name>", "arguments": { ... } })');
		expect(fallback?.name).toBe("call_tool");
	});
});

function mcpCatalog() {
	return [
		{ name: "mcp_docs_lookup", description: "Look up a value.", serverName: "docs" },
		{ name: "mcp_docs_index", description: "List pages.", serverName: "docs" },
		{ name: "mcp_notes_jot", description: "Write a note.", serverName: "notes" },
	];
}

function catalog(): ReadonlyMap<string, RuntimeToolDefinition> {
	return new Map(
		[
			tool("read", "Read a file.", { modelOrder: 100, text: "file contents" }),
			tool("mcp_docs_lookup", "Look up a value."),
			tool("mcp_docs_index", "List pages."),
			tool("mcp_notes_jot", "Write a note."),
		].map((definition) => [definition.name, definition]),
	);
}

function tool(
	name: string,
	description: string,
	options: { readonly modelOrder?: number; readonly text?: string } = {},
): RuntimeToolDefinition {
	return {
		name,
		label: name,
		description,
		inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
		...(options.modelOrder === undefined ? {} : { modelOrder: options.modelOrder }),
		execute: async () => ({ content: [{ type: "text", text: options.text ?? `${name} ran` }] }),
	};
}

function listed(partition: { readonly listed: ReadonlyMap<string, RuntimeToolDefinition> }): readonly string[] {
	return [...partition.listed.values()]
		.sort((left, right) => (left.modelOrder ?? 0) - (right.modelOrder ?? 0))
		.map(({ name }) => name);
}

function call(input: Record<string, unknown>) {
	return { sessionId: "s", turnId: "t", toolCallId: "c", input, signal };
}

function textOf(result: RuntimeToolResult | undefined): string {
	return (result?.content ?? []).map((part) => (part.type === "text" ? part.text : "")).join("\n");
}

function documentOf(entries: readonly ConversationDocumentEntry[]): ConversationDocument {
	const chained = entries.map((entry, index) => ({
		...entry,
		parentId: index === 0 ? null : (entries[index - 1]?.id ?? null),
	}));
	return createSeededConversationDocument({ sessionId: "s", createdAt: 1 }, chained, chained.at(-1)?.id ?? null);
}

function activation(
	id: string,
	toolNames: readonly string[],
	source: unknown = { kind: "call" },
): ConversationDocumentEntry {
	return {
		type: "custom",
		id,
		parentId: null,
		timestamp: new Date(1).toISOString(),
		customType: "tool_activation",
		data: { version: 1, toolNames, source },
	};
}

function compaction(id: string): ConversationDocumentEntry {
	return {
		type: "compaction",
		id,
		parentId: null,
		timestamp: new Date(2).toISOString(),
		summary: "summary",
		firstKeptEntryId: id,
		tokensBefore: 1,
	};
}
