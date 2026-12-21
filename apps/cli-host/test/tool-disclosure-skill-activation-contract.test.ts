import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Api, type AssistantMessage, type AssistantMessageEvent, EventStream, type Model } from "@vetta/ai";
import type { CodingAgentRuntimeComposition } from "@vetta/coding-agent/composition";
import type { CodingAgentRuntimeModelSource } from "@vetta/coding-agent/host-services";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCliPromptRuntimeSources } from "../src/coding-agent-resource-runtime.js";
import { createCodingAgentRuntimeComposition } from "./fixtures/runtime-composition.js";

const PLUGIN_ID = "fixture-design";
const SKILL_NAME = "fixture-design-skill";

/**
 * A plugin skill names the plugin's tools in its body. Invoking the skill loads those tools, so the
 * next request carries the same schemas full disclosure would send, with an unchanged system prompt.
 */
describe("invoking a plugin skill loads the plugin's tools", () => {
	const temporaryDirectories: string[] = [];
	const compositions: CodingAgentRuntimeComposition[] = [];

	beforeEach(async () => {
		const directory = await createTemporaryDirectory("skill-activation-home-");
		vi.stubEnv("VETTA_HOME", directory);
		vi.stubEnv("VETTA_CODING_AGENT_DIR", join(directory, "agent"));
		vi.stubEnv("USERPROFILE", directory);
	});

	afterEach(async () => {
		for (const composition of compositions.splice(0).reverse()) await composition.dispose();
		for (const directory of temporaryDirectories.splice(0).reverse()) {
			await rm(directory, { recursive: true, force: true });
		}
		vi.unstubAllEnvs();
	});

	it("announces the plugin's eligible tools in the invoke_skill result and leaves the request alone", async () => {
		const full = await createHarness("full");
		full.respond(text("full"));
		const fullSession = await full.createSession("full-mode");
		await fullSession.prompt({ text: "design something" });

		const progressive = await createHarness("progressive");
		progressive.respond(
			toolCall("invoke_skill", { name: SKILL_NAME }),
			toolCall("call_tool", { name: "fx_create", arguments: { name: "board" } }),
			text("designed"),
		);
		const session = await progressive.createSession("invoke-skill");
		await session.prompt({ text: "design something" });

		const [beforeSkill, afterSkill, afterCall] = progressive.requests;
		expect(progressive.toolNames(beforeSkill)).not.toContain("fx_create");
		expect(progressive.toolNames(beforeSkill).at(-1)).toBe("call_tool");
		expect(JSON.stringify(afterSkill?.tools)).toBe(JSON.stringify(beforeSkill?.tools));
		expect(afterSkill?.systemPrompt).toBe(beforeSkill?.systemPrompt);
		// The definitions travel with the result of the call that loaded them, with the schemas full mode sends.
		const announcement = afterSkill?.toolResults.at(-1)?.text ?? "";
		for (const name of ["fx_create", "fx_export"]) {
			const sent = full.requests[0]?.tools.find((tool) => tool.name === name);
			expect(announcement).toContain(`## ${name}\n${sent?.description}\nInput schema: `);
		}
		expect(announcement).toContain('"required":["name"]');
		// The gated tool is loaded but cannot run until its gate opens, so its definition is not shown yet.
		expect(announcement).not.toContain("## fx_status");
		expect(JSON.stringify(afterCall?.tools)).toBe(JSON.stringify(beforeSkill?.tools));
		expect(afterCall?.toolResults.at(-1)).toMatchObject({ toolName: "call_tool", isError: false, text: "ok" });
		await fullSession.dispose();
		await session.dispose();
	}, 20_000);

	it("hands the plugin's tool definitions to the first request of a Turn started with the skill", async () => {
		const harness = await createHarness("progressive");
		harness.respond(text("designed"));
		const session = await harness.createSession("prompt-ref");

		await session.prompt({ text: "design something", promptRef: { kind: "skill", name: SKILL_NAME } });

		const [first] = harness.requests;
		expect(harness.toolNames(first)).not.toContain("fx_create");
		expect(harness.toolNames(first).at(-1)).toBe("call_tool");
		// The definitions are context the system added to the user's input, not part of the user's words.
		const texts = (first?.messages ?? []).map(({ role, content }) => ({
			role,
			text: content.map((part) => part.text ?? "").join(""),
		}));
		const announcement = texts.find(({ text }) => text.startsWith("Tool definitions"));
		expect(announcement?.role).toBe("user");
		expect(announcement?.text).toContain("## fx_create\nCreate a fixture canvas.\nInput schema: ");
		expect(announcement?.text).toContain("## fx_export\nExport the canvas.\nInput schema: ");
		// A tool the plugin's policy denies is not shown to the model.
		expect(announcement?.text).not.toContain("## fx_status");
		expect(texts.find(({ text }) => text === "design something")).toBeDefined();
		await session.dispose();
	}, 20_000);

	it("applies a changed tool loading setting from the next Turn", async () => {
		let mode: "full" | "progressive" = "progressive";
		const harness = await createHarness("progressive", () => mode);
		harness.respond(text("first"), text("second"));
		const session = await harness.createSession("setting-toggle");

		await session.prompt({ text: "design something" });
		mode = "full";
		await session.prompt({ text: "design again" });

		const [progressive, full] = harness.requests;
		expect(harness.toolNames(progressive)).toContain("tool_search");
		expect(harness.toolNames(progressive)).not.toContain("fx_create");
		expect(progressive?.systemPrompt).toContain("# Deferred tools");
		expect(harness.toolNames(full)).not.toContain("tool_search");
		expect(harness.toolNames(full)).toEqual(expect.arrayContaining(["fx_create", "fx_export"]));
		expect(full?.systemPrompt).not.toContain("# Deferred tools");
		await session.dispose();
	}, 20_000);

	async function createHarness(
		toolDisclosure: "full" | "progressive",
		resolveToolDisclosure?: () => "full" | "progressive",
	) {
		const root = await createTemporaryDirectory("skill-activation-");
		const workspace = join(root, "workspace");
		const skillDir = join(root, "skills", SKILL_NAME);
		await mkdir(workspace, { recursive: true });
		await mkdir(skillDir, { recursive: true });
		await writeFile(
			join(skillDir, "SKILL.md"),
			`---\nname: ${SKILL_NAME}\ndescription: Design with the fixture canvas\n---\nCreate the canvas with fx_create, check it with fx_status, then export it with fx_export.\n`,
			"utf8",
		);
		const requests: RecordedRequest[] = [];
		const responses: AssistantMessage[] = [];
		const composition = await createCodingAgentRuntimeComposition({
			conversationDir: join(root, "conversations"),
			agentDir: join(root, "agent"),
			cwd: workspace,
			modelRegistry: modelRegistry(),
			initialModel: MODEL,
			initialThinkingLevel: "off",
			enableSubagents: false,
			toolDisclosure,
			resolveToolDisclosure,
			createPromptRuntimeSources: createCliPromptRuntimeSources,
			streamFn: (_model, context) => {
				requests.push(
					JSON.parse(
						JSON.stringify({
							messages: context.messages,
							toolResults: context.messages.flatMap((message) =>
								message.role === "toolResult"
									? [
											{
												toolName: message.toolName,
												isError: message.isError,
												text: message.content
													.map((part) => (part.type === "text" ? part.text : ""))
													.join(""),
											},
										]
									: [],
							),
							systemPrompt: context.systemPrompt,
							tools: (context.tools ?? []).map(({ name, description, parameters }) => ({
								name,
								description,
								parameters,
							})),
						}),
					) as RecordedRequest,
				);
				const response = responses.shift();
				if (!response) throw new Error("Missing recorded response");
				return new RecordedAssistantStream(response);
			},
		});
		compositions.push(composition);
		return {
			requests,
			respond: (...messages: AssistantMessage[]) => responses.push(...messages),
			toolNames: (request: RecordedRequest | undefined) => request?.tools.map(({ name }) => name) ?? [],
			createSession: (sessionId: string) =>
				composition.createSession({
					sessionId,
					cwd: workspace,
					includeAgentSkills: false,
					agentPlugins: {
						skillPathContributions: [{ pluginId: PLUGIN_ID, paths: [skillDir] }],
						toolContributions: [
							pluginTool("fx_create", "Create a fixture canvas.", ["name"]),
							pluginTool("fx_status", "Report canvas status."),
							pluginTool("fx_export", "Export the canvas.", ["format"]),
						],
						toolPolicyContributions: [{ pluginId: PLUGIN_ID, deny: ["fx_status"] }],
					},
					invokePluginTool: async () => ({ value: { text: "ok" }, effects: [] }),
				}),
		};
	}

	async function createTemporaryDirectory(prefix: string): Promise<string> {
		const directory = await mkdtemp(join(tmpdir(), prefix));
		temporaryDirectories.push(directory);
		return directory;
	}
});

interface RecordedRequest {
	readonly messages: Array<{ readonly role: string; readonly content: Array<{ readonly text?: string }> }>;
	readonly toolResults: Array<{ readonly toolName: string; readonly isError: boolean; readonly text: string }>;
	readonly systemPrompt: string | undefined;
	readonly tools: Array<{ readonly name: string; readonly description: string; readonly parameters: unknown }>;
}

function pluginTool(name: string, description: string, required: readonly string[] = []) {
	return {
		pluginId: PLUGIN_ID,
		id: name,
		name,
		description,
		parameters: {
			type: "object",
			properties: Object.fromEntries(required.map((field) => [field, { type: "string" }])),
			required: [...required],
		},
		handlerId: `${name}-handler`,
		scope_use: ["cli"],
	};
}

class RecordedAssistantStream extends EventStream<AssistantMessageEvent, AssistantMessage> {
	constructor(message: AssistantMessage) {
		super(
			(event) => event.type === "done" || event.type === "error",
			(event) => {
				if (event.type === "done") return event.message;
				if (event.type === "error") return event.error;
				throw new Error("Unexpected assistant event");
			},
		);
		queueMicrotask(() => this.push({ type: "done", reason: message.stopReason as "stop", message }));
	}
}

function toolCall(name: string, args: Record<string, unknown>): AssistantMessage {
	return assistantMessage([{ type: "toolCall", id: `${name}-call`, name, arguments: args }], "toolUse");
}

function text(value: string): AssistantMessage {
	return assistantMessage([{ type: "text", text: value }]);
}

function assistantMessage(
	content: AssistantMessage["content"],
	stopReason: AssistantMessage["stopReason"] = "stop",
): AssistantMessage {
	return {
		role: "assistant",
		content,
		api: MODEL.api,
		provider: MODEL.provider,
		model: MODEL.id,
		usage: {
			input: 1,
			output: 1,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		timestamp: 2,
	};
}

function modelRegistry(): CodingAgentRuntimeModelSource {
	return {
		refresh() {},
		getAvailable: () => [MODEL],
		find: (provider, modelId) => (provider === MODEL.provider && modelId === MODEL.id ? MODEL : undefined),
		getApiKey: async () => "test-key",
		setServerToken() {},
		loadRemoteModels: async () => undefined,
	};
}

const MODEL: Model<Api> = {
	id: "recorded-model",
	name: "Recorded Model",
	api: "openai-responses",
	provider: "test",
	baseUrl: "https://example.test",
	reasoning: true,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 8_000,
	maxTokens: 1_000,
};
