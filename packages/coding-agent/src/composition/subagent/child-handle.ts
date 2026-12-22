import type { AssistantMessage, Message } from "@vetta/ai";
import type { RuntimeActiveSession } from "@vetta/runtime-core";
import type { SessionContextRecord } from "@vetta/runtime-core/kernel";
import type {
	SubagentChildHandle,
	SubagentContextRecord,
	SubagentStandbyReason,
	SubagentUsageSnapshot,
} from "@vetta/runtime-subagents";
import {
	CODING_AGENT_BACKGROUND_TASKS_READ,
	readCodingAgentBackgroundTaskSettledObservation,
} from "../../execution/background/background-work-session-extension-contract.js";
import type { TodoItem } from "../../features/todo/contracts.js";
import {
	CODING_AGENT_TODO_READ,
	readCodingAgentTodoObservation,
} from "../../features/todo/todo-session-extension-contract.js";
import { CODING_AGENT_MODEL_AUTHORED_PROMPT_METADATA_KEY } from "../../runtime-contracts/prompt-runtime.js";

export interface CodingAgentSubagentChildHandleOptions {
	readonly session: RuntimeActiveSession;
	readonly sessionFile?: string;
	appendContext(records: readonly SessionContextRecord[]): void;
	deliverContext(records: readonly SessionContextRecord[]): Promise<void>;
	/** Queues text into the running turn; resolves false when the session is idle. */
	steer(text: string): Promise<boolean>;
	stopProcesses(): Promise<void>;
	disposeComposition(): Promise<void>;
	onTodoItemsChanged?(items: readonly Readonly<Pick<TodoItem, "content" | "status">>[]): void;
}

/** 将 Coding Agent Session 收窄为通用协调器所需的 Child Handle。 */
export function createCodingAgentSubagentChildHandle(
	options: CodingAgentSubagentChildHandleOptions,
): SubagentChildHandle {
	const hasTodoRead = options.session.hasExtension?.(CODING_AGENT_TODO_READ) === true;
	const unsubscribeTodo =
		hasTodoRead && options.onTodoItemsChanged
			? options.session.subscribe((event) => {
					const items = readCodingAgentTodoObservation(event);
					if (items) options.onTodoItemsChanged?.(items);
				})
			: undefined;
	if (hasTodoRead && options.onTodoItemsChanged) {
		options.onTodoItemsChanged(options.session.invokeExtensionSync?.(CODING_AGENT_TODO_READ, undefined) ?? []);
	}
	let disposed = false;
	return {
		sessionId: options.session.sessionId,
		sessionFile: options.sessionFile,
		prompt: async (text, context) => {
			await options.session.prompt({
				text,
				metadata: { [CODING_AGENT_MODEL_AUTHORED_PROMPT_METADATA_KEY]: true },
				...(context && context.length > 0 ? { context: context.map(toSessionContextRecord) } : {}),
			});
		},
		steer: async (text) => {
			if (!(await options.steer(text))) throw new Error("Subagent has no running turn to steer");
		},
		stopProcesses: () => options.stopProcesses(),
		readWait: () => readBackgroundWait(options.session),
		sendMessage: async (text) => {
			options.appendContext([contextRecord("subagent-message", text)]);
		},
		followUp: async (text) => {
			await options.deliverContext([contextRecord("subagent-followup", text)]);
		},
		abort: () => {
			void options.session.abort("Subagent interrupted").catch(() => undefined);
		},
		waitForIdle: () => waitForIdle(options.session),
		isStreaming: () => options.session.readState().isStreaming,
		getLastAssistantText: () => lastAssistantText(options.session.readMessages()),
		readUsage: () => readCodingAgentSessionUsage(options.session.readMessages()),
		dispose: async () => {
			if (disposed) return;
			disposed = true;
			unsubscribeTodo?.();
			try {
				await options.session.dispose();
			} finally {
				await options.disposeComposition();
			}
		},
		subscribe: (listener) =>
			options.session.subscribe((event) => {
				if (readCodingAgentBackgroundTaskSettledObservation(event)) {
					listener({ type: "background_settled" });
					return;
				}
				if (event.type !== "session.lifecycle") return;
				if (event.phase === "agent_start") listener({ type: "agent_start" });
				if (event.phase === "agent_end" || event.phase === "aborted") {
					listener({ type: "agent_end" });
				}
			}),
	};
}

function toSessionContextRecord(record: SubagentContextRecord): SessionContextRecord {
	return contextRecord(record.type, record.text);
}

/** The oldest background command still running is what a standby child waits for. */
function readBackgroundWait(session: RuntimeActiveSession): SubagentStandbyReason | undefined {
	if (session.hasExtension?.(CODING_AGENT_BACKGROUND_TASKS_READ) !== true) return undefined;
	const tasks = session.invokeExtensionSync?.(CODING_AGENT_BACKGROUND_TASKS_READ, undefined) ?? [];
	const oldest = tasks
		.filter((task) => task.status === "running")
		.sort((left, right) => left.startedAt - right.startedAt)[0];
	return oldest ? { kind: "background-command", label: oldest.command, since: oldest.startedAt } : undefined;
}

function contextRecord(type: string, text: string): SessionContextRecord {
	return {
		type,
		content: [{ type: "text", text }],
		modelVisible: true,
		display: false,
	};
}

async function waitForIdle(session: RuntimeActiveSession): Promise<void> {
	if (!session.readState().isStreaming) return;
	await new Promise<void>((resolve) => {
		const unsubscribe = session.subscribe((event) => {
			if (event.type !== "session.lifecycle") return;
			if (event.phase !== "agent_end" && event.phase !== "aborted") return;
			unsubscribe();
			resolve();
		});
	});
}

function lastAssistantText(messages: readonly Message[]): string | undefined {
	const message = [...messages].reverse().find((candidate) => candidate.role === "assistant");
	if (!message || message.role !== "assistant") return undefined;
	return message.content
		.filter((part) => part.type === "text")
		.map((part) => part.text)
		.join("");
}

/** A session's spend so far: the sum over its assistant messages. */
export function readCodingAgentSessionUsage(messages: readonly Message[]): SubagentUsageSnapshot {
	const usage = {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		costTotal: 0,
	};
	for (const message of messages) {
		if (message.role !== "assistant") continue;
		const assistant = message as AssistantMessage;
		usage.input += assistant.usage.input;
		usage.output += assistant.usage.output;
		usage.cacheRead += assistant.usage.cacheRead;
		usage.cacheWrite += assistant.usage.cacheWrite;
		usage.costTotal += assistant.usage.cost.total;
	}
	return usage;
}
