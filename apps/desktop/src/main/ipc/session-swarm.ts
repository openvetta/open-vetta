import {
	CODING_AGENT_SWARM_BOARD_PAGE,
	CODING_AGENT_SWARM_DIRECT_MESSAGE,
	CODING_AGENT_SWARM_END,
	CODING_AGENT_SWARM_READ_EARLIER,
	CODING_AGENT_SWARM_READ_VIEW,
	CODING_AGENT_SWARM_RESTORE_DISCARD,
	CODING_AGENT_SWARM_RESUME_AFTER_RESTART,
	CODING_AGENT_SWARM_UNDO_LANDING,
	CODING_AGENT_SWARM_VIEW_OBSERVATION,
	type CodingAgentSwarmEndChoice,
	type CodingAgentSwarmView,
} from "@vetta/coding-agent/session-extensions";
import type { RuntimeHost } from "@vetta/runtime-core";
import {
	type SessionExtensionEndpointToken,
	type SessionExtensionObservation,
	sessionExtensionObservation,
} from "@vetta/runtime-core/session-extensions";
import { BOARD_READ_MAX_LIMIT, type BoardQuery, parseMemberName } from "@vetta/runtime-swarm";
import { ipcMain } from "electron";
import { SWARM_IPC_CHANNELS, SWARM_UNAVAILABLE_ERROR } from "../../shared/swarm-ipc.js";

type SwarmRuntime = Pick<RuntimeHost, "hasSessionExtension" | "invokeSessionExtension">;

/** A direct message is typed by the user; anything longer than this is not a message. */
const MAX_DIRECTIVE_CHARS = 100_000;
const MAX_QUERY_CHARS = 500;
const MAX_ID_CHARS = 200;

function fail(message: string): never {
	throw new Error(`Invalid swarm request: ${message}`);
}

function sessionIdOf(value: unknown): string {
	if (typeof value !== "string" || value.length === 0) fail("sessionId");
	return value;
}

function boundedString(value: unknown, field: string, max: number): string {
	if (typeof value !== "string" || value.length === 0 || value.length > max) fail(field);
	return value;
}

function workerNameOf(value: unknown): string {
	if (typeof value !== "string") fail("worker");
	const parsed = parseMemberName(value);
	if (!parsed.ok) fail("worker");
	return parsed.name;
}

function seqOf(value: unknown, field: string): number | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) fail(field);
	return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseBoardQuery(value: unknown): BoardQuery {
	if (!isRecord(value)) fail("query");
	const text = (field: "from" | "mentions" | "query") =>
		value[field] === undefined ? undefined : boundedString(value[field], field, MAX_QUERY_CHARS);
	const limit = value.limit;
	if (
		limit !== undefined &&
		(typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > BOARD_READ_MAX_LIMIT)
	) {
		fail("limit");
	}
	const query: BoardQuery = {
		from: text("from"),
		mentions: text("mentions"),
		query: text("query"),
		afterSeq: seqOf(value.afterSeq, "afterSeq"),
		beforeSeq: seqOf(value.beforeSeq, "beforeSeq"),
		limit: limit as number | undefined,
	};
	return Object.fromEntries(Object.entries(query).filter(([, field]) => field !== undefined)) as BoardQuery;
}

export function parseEndChoice(value: unknown): CodingAgentSwarmEndChoice | undefined {
	if (value === undefined) return undefined;
	if (!isRecord(value)) fail("choice");
	if (value.kind === "land-all" || value.kind === "discard-all") return { kind: value.kind };
	if (value.kind !== "per-worker" || !isRecord(value.decisions)) fail("choice");
	const decisions: Record<string, "land" | "discard"> = {};
	for (const [worker, decision] of Object.entries(value.decisions)) {
		if (decision !== "land" && decision !== "discard") fail("choice");
		decisions[workerNameOf(worker)] = decision;
	}
	return { kind: "per-worker", decisions };
}

function parseResumeDecision(value: unknown): "continue" | "end" {
	if (value !== "continue" && value !== "end") fail("decision");
	return value;
}

/**
 * The current swarm view as a session event, for a renderer that subscribes after the swarm started.
 * The view is pushed only when it changes; a reload or a newly opened window needs it replayed once.
 */
export async function readSwarmViewReplay(
	runtime: SwarmRuntime,
	sessionId: string,
): Promise<SessionExtensionObservation<CodingAgentSwarmView | null> | null> {
	if (!runtime.hasSessionExtension(sessionId, CODING_AGENT_SWARM_READ_VIEW)) return null;
	const view: CodingAgentSwarmView | null = await runtime.invokeSessionExtension(
		sessionId,
		CODING_AGENT_SWARM_READ_VIEW,
		undefined,
	);
	return view ? sessionExtensionObservation(CODING_AGENT_SWARM_VIEW_OBSERVATION, view) : null;
}

/** Swarm user actions. Every argument is checked here: the renderer is not trusted to send well-formed input. */
export function registerSessionSwarmIpc(getRuntime: () => SwarmRuntime): () => void {
	const unavailable = { ok: false, error: SWARM_UNAVAILABLE_ERROR } as const;
	/** Sessions without a swarm extension answer with `fallback` instead of throwing. */
	const invoke = <Input, Output, Fallback>(
		sessionId: string,
		token: SessionExtensionEndpointToken<Input, Output>,
		input: Input,
		fallback: Fallback,
	): Promise<Output> | Fallback => {
		const runtime = getRuntime();
		if (!runtime.hasSessionExtension(sessionId, token)) return fallback;
		return runtime.invokeSessionExtension(sessionId, token, input);
	};

	ipcMain.handle(SWARM_IPC_CHANNELS.AVAILABLE, (_event, sessionId: unknown) =>
		getRuntime().hasSessionExtension(sessionIdOf(sessionId), CODING_AGENT_SWARM_READ_VIEW),
	);

	ipcMain.handle(SWARM_IPC_CHANNELS.BOARD_PAGE, (_event, sessionId: unknown, query: unknown) =>
		invoke(sessionIdOf(sessionId), CODING_AGENT_SWARM_BOARD_PAGE, parseBoardQuery(query), {
			posts: [],
			hasMore: false,
		}),
	);

	ipcMain.handle(SWARM_IPC_CHANNELS.READ_EARLIER, (_event, sessionId: unknown, swarmId: unknown) =>
		invoke(
			sessionIdOf(sessionId),
			CODING_AGENT_SWARM_READ_EARLIER,
			{ swarmId: boundedString(swarmId, "swarmId", MAX_ID_CHARS) },
			null,
		),
	);

	ipcMain.handle(SWARM_IPC_CHANNELS.DIRECT_MESSAGE, (_event, sessionId: unknown, worker: unknown, text: unknown) => {
		const id = sessionIdOf(sessionId);
		const input = { worker: workerNameOf(worker), text: boundedString(text, "text", MAX_DIRECTIVE_CHARS) };
		if (!input.text.trim()) fail("text");
		return invoke(id, CODING_AGENT_SWARM_DIRECT_MESSAGE, input, unavailable);
	});

	ipcMain.handle(SWARM_IPC_CHANNELS.END, (_event, sessionId: unknown, choice: unknown) => {
		const id = sessionIdOf(sessionId);
		const parsed = parseEndChoice(choice);
		return invoke(id, CODING_AGENT_SWARM_END, parsed ? { choice: parsed } : {}, unavailable);
	});

	ipcMain.handle(SWARM_IPC_CHANNELS.RESUME_AFTER_RESTART, (_event, sessionId: unknown, decision: unknown) =>
		invoke(
			sessionIdOf(sessionId),
			CODING_AGENT_SWARM_RESUME_AFTER_RESTART,
			{ decision: parseResumeDecision(decision) },
			unavailable,
		),
	);

	ipcMain.handle(SWARM_IPC_CHANNELS.UNDO_LANDING, (_event, sessionId: unknown, landingId: unknown) =>
		invoke(
			sessionIdOf(sessionId),
			CODING_AGENT_SWARM_UNDO_LANDING,
			{ landingId: boundedString(landingId, "landingId", MAX_ID_CHARS) },
			unavailable,
		),
	);

	ipcMain.handle(SWARM_IPC_CHANNELS.RESTORE_DISCARD, (_event, sessionId: unknown, landingId: unknown) =>
		invoke(
			sessionIdOf(sessionId),
			CODING_AGENT_SWARM_RESTORE_DISCARD,
			{ landingId: boundedString(landingId, "landingId", MAX_ID_CHARS) },
			unavailable,
		),
	);

	return () => {
		for (const channel of Object.values(SWARM_IPC_CHANNELS)) ipcMain.removeHandler(channel);
	};
}
