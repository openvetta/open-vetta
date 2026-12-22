import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Api, Context, Message, Model } from "@vetta/ai";
import { createPacedAssistantStream, type PacedAssistantTurn } from "@vetta/ai/testing";
import type { RuntimeHostSession, SessionEvent } from "@vetta/runtime-core";
import type { SessionExtensionFunctionSource } from "@vetta/runtime-core/session-extensions";
import { WorkingCopyService } from "@vetta/runtime-node/working-copy";
import type { Post } from "@vetta/runtime-swarm";
import type { CodingAgentSwarmActivity, CodingAgentSwarmHostPort } from "../../../src/composition/contracts/index.js";
import {
	type CodingAgentSwarmView,
	readCodingAgentSwarmPostsObservation,
	readCodingAgentSwarmViewObservation,
} from "../../../src/composition/swarm/swarm-session-extension-contract.js";
import type { ConversationScenario, SwarmSessionSettings } from "../../../src/profiles/index.js";
import type { CodingAgentPluginRuntimeSource } from "../../../src/runtime-contracts/index.js";
import {
	createCodingAgentRuntimeComposition,
	type TestCodingAgentRuntimeComposition,
} from "../../fixtures/conversation-persistence.js";
import { createFileSettingsRuntime } from "../../fixtures/file-settings-runtime.js";
import { createTestSessionResourceRuntime } from "../../fixtures/node-resource-runtime.js";

export const SWARM: SwarmSessionSettings = {
	maxActiveWorkers: 5,
	maxWorkersPerSwarm: 16,
	dangerousCommandFlags: [],
};

export const MODEL: Model<Api> = {
	id: "scripted-model",
	name: "Scripted Model",
	api: "openai-responses",
	provider: "test",
	baseUrl: "https://example.test",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 200_000,
	maxTokens: 8_000,
};

const IDENTITY = {
	GIT_AUTHOR_NAME: "t",
	GIT_AUTHOR_EMAIL: "t@example.test",
	GIT_COMMITTER_NAME: "t",
	GIT_COMMITTER_EMAIL: "t@example.test",
};

/** Who a model call speaks for, read from its system prompt. */
export type Speaker = { readonly kind: "coordinator" } | { readonly kind: "worker"; readonly name: string };

export interface ModelCall {
	readonly speaker: Speaker;
	/** "provider/id" of the model the call went to. */
	readonly model: string;
	readonly context: Context;
	readonly toolNames: readonly string[];
	readonly signal?: AbortSignal;
}

/** A scripted reply; `delayMs` holds it back before its first event, so the turn can be caught mid-way. */
export type ScriptedTurn = PacedAssistantTurn & { readonly delayMs?: number };

export type Script = (call: ModelCall) => ScriptedTurn;

export interface SwarmHarness {
	readonly root: string;
	readonly workspace: string;
	readonly composition: TestCodingAgentRuntimeComposition;
	readonly calls: ModelCall[];
	session: RuntimeHostSession;
	readonly views: (CodingAgentSwarmView | null)[];
	readonly posts: Post[];
	/** What the swarm told the host about its workers being at work. */
	readonly activities: readonly CodingAgentSwarmActivity[];
	readonly events: SessionEvent[];
	/** Resolves when `predicate` holds over the harness, checking after every event and every 20 ms. */
	until(predicate: () => boolean, label: string, timeoutMs?: number): Promise<void>;
	latestView(): CodingAgentSwarmView | null | undefined;
	/** The latest view says the swarm has ended; an ended swarm's view stays available for review. */
	swarmEnded(): boolean;
	reopen(): Promise<void>;
	dispose(): Promise<void>;
}

export interface SwarmHarnessOptions {
	readonly script: Script;
	readonly scenario?: ConversationScenario;
	readonly swarm?: SwarmSessionSettings | undefined;
	/** Omit the host port: general workers then work under write claims. */
	readonly withoutHost?: boolean;
	readonly toolNames?: readonly string[];
	readonly executionMode?: "sandbox" | "full-access";
	/** Stands in for the host's browser profile leases; by default every lease is granted at once. */
	readonly browserProfileLeases?: Pick<
		CodingAgentSwarmHostPort,
		"acquireBrowserProfileLease" | "listBrowserProfileWaits"
	>;
	/** The host's session functions, such as where sandbox approvals are shown. */
	readonly sessionExtensionFunctions?: SessionExtensionFunctionSource;
	/** Loads skills from the agent directory (`<root>/agent/skills`), as the desktop does. */
	readonly withSkills?: boolean;
	/** Stands in for the installed plugins, which workers share with the coordinator. */
	readonly pluginRuntime?: CodingAgentPluginRuntimeSource;
	/** Models the session can use besides MODEL, which the coordinator runs on. */
	readonly extraModels?: readonly Model<Api>[];
}

export async function createSwarmHarness(options: SwarmHarnessOptions): Promise<SwarmHarness> {
	const root = await mkdtemp(join(tmpdir(), "vetta-swarm-"));
	const workspace = join(root, "workspace");
	await mkdir(workspace, { recursive: true });
	await writeFile(join(workspace, "README.md"), "seed\n");
	git(workspace, "init", "-q", "-b", "main");
	git(workspace, "add", "-A");
	git(workspace, "commit", "-q", "-m", "seed");

	const copies = new WorkingCopyService({ root: join(root, "copies"), resolveGit: async () => "git" });
	const activities: CodingAgentSwarmActivity[] = [];
	const host: CodingAgentSwarmHostPort = {
		workingCopies: {
			open: async ({ workerId, coordinatorCwd }) => {
				const opened = await copies.open({ id: workerId, dir: coordinatorCwd });
				return opened.kind === "use-claims"
					? { kind: "claims", reason: opened.reason }
					: { kind: "copy", copyKind: opened.copy.kind, cwd: opened.copy.cwd };
			},
			sync: (id) => copies.sync(id),
			land: (id) => copies.land(id),
			undo: (id, landingId, undoOptions) => copies.undo(id, landingId, undoOptions),
			measure: (id) => copies.measure(id),
			discard: async (id) => {
				await copies.discard(id);
			},
			restore: async (id) => {
				const copy = await copies.restore(id);
				return { kind: "copy", copyKind: copy.kind, cwd: copy.cwd };
			},
			forget: (id) => copies.forget(id),
		},
		reportWorkerSession: () => () => {},
		reportActivity: (activity) => activities.push(activity),
		acquireBrowserProfileLease: async () => ({ release() {} }),
		listBrowserProfileWaits: () => [],
		...options.browserProfileLeases,
	};

	const models = [MODEL, ...(options.extraModels ?? [])];
	const calls: ModelCall[] = [];
	const streamFn = (model: Model<Api>, context: Context, streamOptions?: { signal?: AbortSignal }) => {
		const call: ModelCall = {
			speaker: speakerOf(context),
			model: `${model.provider}/${model.id}`,
			context,
			toolNames: (context.tools ?? []).map((tool) => tool.name),
			signal: streamOptions?.signal,
		};
		calls.push(call);
		const turn = options.script(call);
		return createPacedAssistantStream(
			model,
			turn,
			{ firstEventMs: turn.delayMs ?? 0, charsPerSecond: 1_000_000, chunkChars: 4_000 },
			streamOptions?.signal,
		);
	};

	const composition = await createCodingAgentRuntimeComposition({
		cwd: workspace,
		agentDir: join(root, "agent"),
		conversationDir: join(root, "conversations"),
		hookConfigLayers: [],
		scenario: options.scenario ?? "project",
		initialModel: MODEL,
		initialThinkingLevel: "off",
		enableSubagents: true,
		activation: {
			mode: "explicit",
			toolNames: options.toolNames ?? ["read", "write", "edit", "bash", "spawn_agent", "ask_user_question"],
		},
		modelRegistry: {
			refresh() {},
			getAvailable: () => models,
			find: (provider, modelId) =>
				models.find((model) => model.provider === provider && model.id === modelId) ?? MODEL,
			getApiKey: async () => "test-key",
			setServerToken() {},
			loadRemoteModels: async () => undefined,
		},
		streamFn,
		...(options.withSkills
			? {
					createPromptRuntimeSources: async ({ cwd, runtimeSkillPaths }) => {
						const agentDir = join(root, "agent");
						const settingsSource = createFileSettingsRuntime(cwd, agentDir);
						const resourceSource = createTestSessionResourceRuntime({
							cwd,
							agentDir,
							settings: settingsSource,
							includeAgentSkills: false,
							noExtensions: true,
							noPromptTemplates: true,
							noThemes: true,
						});
						await resourceSource.reload();
						await resourceSource.setRuntimeSkillPaths([...runtimeSkillPaths]);
						return { resourceSource, settingsSource };
					},
				}
			: {}),
		...(options.withoutHost ? {} : { swarmHost: host }),
		...(options.pluginRuntime ? { createPluginRuntime: () => options.pluginRuntime } : {}),
		...(options.sessionExtensionFunctions ? { sessionExtensionFunctions: options.sessionExtensionFunctions } : {}),
	});

	const views: (CodingAgentSwarmView | null)[] = [];
	const posts: Post[] = [];
	const events: SessionEvent[] = [];
	const waiters = new Set<() => void>();
	const swarm = "swarm" in options ? options.swarm : SWARM;
	const sessionOptions = {
		sessionId: "coordinator",
		includeAgentSkills: false,
		...(swarm ? { swarm } : {}),
		...(options.executionMode ? { executionMode: options.executionMode } : {}),
	};
	let unsubscribe = () => {};
	const watch = (session: RuntimeHostSession) => {
		unsubscribe = session.subscribe((event) => {
			events.push(event);
			const view = readCodingAgentSwarmViewObservation(event);
			if (view !== undefined) views.push(view);
			const added = readCodingAgentSwarmPostsObservation(event);
			if (added) posts.push(...added);
			for (const wake of waiters) wake();
		});
	};
	const harness: SwarmHarness = {
		root,
		workspace,
		composition,
		calls,
		session: await composition.createSession(sessionOptions),
		views,
		posts,
		activities,
		events,
		async until(predicate, label, timeoutMs = 15_000) {
			const deadline = Date.now() + timeoutMs;
			while (!predicate()) {
				if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}\n${trace()}`);
				await new Promise<void>((resolve) => {
					const timer = setTimeout(done, 20);
					function done() {
						clearTimeout(timer);
						waiters.delete(done);
						resolve();
					}
					waiters.add(done);
				});
			}
		},
		latestView: () => views.at(-1),
		swarmEnded: () => views.at(-1)?.phase.kind === "ended",
		async reopen() {
			unsubscribe();
			await harness.session.dispose();
			harness.session = await composition.resumeSession(sessionOptions);
			watch(harness.session);
		},
		async dispose() {
			unsubscribe();
			await harness.session.dispose().catch(() => undefined);
			await composition.dispose();
			// A git measurement may still hold a working copy when the session closes; Windows then refuses to delete it.
			await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
		},
	};
	watch(harness.session);
	function trace(): string {
		return [
			...calls.map(({ speaker, context, toolNames }) => {
				const last = context.messages.at(-1);
				const who = speaker.kind === "worker" ? `@${speaker.name}` : "coordinator";
				return `${who} [${toolNames.join(",")}] last=${last?.role}: ${last ? messageText(last).slice(0, 300) : ""}`;
			}),
			`views: ${JSON.stringify(views.map((view) => view && { phase: view.phase, coordinator: view.coordinator, members: view.members.map((m) => [m.name, m.state, m.unlandedChanges]) }))}`,
			`posts: ${JSON.stringify(posts.map((post) => [post.seq, post.source, "text" in post ? post.text.slice(0, 80) : ""]))}`,
			`errors: ${JSON.stringify(events.filter((event) => JSON.stringify(event).includes("rror")).map((event) => JSON.stringify(event).slice(0, 400)))}`,
		].join("\n");
	}
	return harness;
}

function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, { cwd, env: { ...process.env, ...IDENTITY }, encoding: "utf8" });
}

function speakerOf(context: Context): Speaker {
	const match = /You are @([a-z][a-z0-9_-]*), a \w+ worker in a Vetta swarm/.exec(context.systemPrompt ?? "");
	return match?.[1] ? { kind: "worker", name: match[1] } : { kind: "coordinator" };
}

/** Every text the model has been shown, flattened; scripts match markers in it. */
export function contextText(context: Context): string {
	return context.messages.map(messageText).join("\n");
}

export function messageText(message: Message): string {
	if (typeof message.content === "string") return message.content;
	return message.content.map((part) => ("text" in part ? part.text : "")).join("");
}

export function assistantTurns(context: Context): number {
	return context.messages.filter((message) => message.role === "assistant").length;
}

export function lastMessage(context: Context): Message | undefined {
	return context.messages.at(-1);
}
