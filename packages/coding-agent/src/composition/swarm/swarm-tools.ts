import { type Static, Type } from "@sinclair/typebox";
import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { BOARD_READ_MAX_LIMIT, MAX_SPAWN_BATCH } from "@vetta/runtime-swarm";
import type { CodingAgentRuntimeToolRegistration } from "../../runtime-contracts/index.js";
import { SWARM_COORDINATOR_GUIDANCE } from "./worker-profiles.js";

/** Tool names and inputs follow contracts.md「工具」. */
export const SWARM_SPAWN_TOOL_NAME = "swarm_spawn";
export const SWARM_TASKS_TOOL_NAME = "swarm_tasks";
export const SWARM_LAND_TOOL_NAME = "swarm_land";
export const SWARM_REMOVE_TOOL_NAME = "swarm_remove";
export const SWARM_END_TOOL_NAME = "swarm_end";
export const BOARD_POST_TOOL_NAME = "board_post";
export const BOARD_READ_TOOL_NAME = "board_read";
export const SWARM_CLAIM_TOOL_NAME = "swarm_claim";

/** Visible to the coordinator only while a swarm runs; `swarm_spawn` is always there. */
export const SWARM_RUNNING_COORDINATOR_TOOL_NAMES: readonly string[] = [
	SWARM_TASKS_TOOL_NAME,
	SWARM_LAND_TOOL_NAME,
	SWARM_REMOVE_TOOL_NAME,
	SWARM_END_TOOL_NAME,
	BOARD_POST_TOOL_NAME,
	BOARD_READ_TOOL_NAME,
];

const SpawnSchema = Type.Object({
	goal: Type.String({
		minLength: 1,
		description:
			"What the whole swarm is for: one line for the user, in the user's language. Repeat it when adding workers, or reword it if the goal changed.",
	}),
	tasks: Type.Optional(
		Type.Array(
			Type.Object({
				title: Type.String({ minLength: 1, description: "One line for the user, in the user's language." }),
				worker: Type.Optional(
					Type.String({ description: "Who does it: a worker of this call or an earlier one." }),
				),
			}),
			{
				description:
					"The tasks that make up the goal; the user follows progress by them. A worker named by none gets one task from its title.",
			},
		),
	),
	workspace: Type.Optional(
		Type.Union([Type.Literal("copy"), Type.Literal("shared")], {
			description:
				"Where general workers write; set by the call that opens the swarm, the same for all its workers. copy (default): each in its own working copy, which you review and land. shared: all in your directory, each only in its own `paths`; edits take effect at once, with nothing to land or undo.",
		}),
	),
	workers: Type.Array(
		Type.Object(
			{
				name: Type.String({
					pattern: "^[a-z][a-z0-9_-]{0,31}$",
					description: "Unique in this swarm, retired workers included. Not coordinator, all or user.",
				}),
				kind: Type.Union([Type.Literal("general"), Type.Literal("readonly"), Type.Literal("verifier")]),
				brief: Type.String({
					minLength: 1,
					description: "The whole task. The worker cannot see this conversation, so include every fact it needs.",
				}),
				title: Type.Optional(Type.String({ description: "One line for the user, in the user's language." })),
				model: Type.Optional(
					Type.String({
						description:
							"provider/model id of a model this session can use; an unknown one fails the call and lists the available models. Leave it out to use the user's default worker model, or this session's model when none is set or it is unavailable.",
					}),
				),
				paths: Type.Optional(
					Type.Array(Type.String({ minLength: 1 }), {
						description:
							"Required for a general worker when workspace is shared, otherwise leave it out: the files or folders it owns, relative to your directory. No two workers' paths may overlap.",
					}),
				),
				todos: Type.Optional(
					Type.Array(Type.String(), { description: "Pre-filled into the worker's own todo list." }),
				),
			},
			// A field the tool does not know fails the call instead of being dropped, so a stale instruction (such as
			// the retired `agentProfile`) is noticed rather than silently ignored.
			{ additionalProperties: false },
		),
		{ minItems: 1, maxItems: MAX_SPAWN_BATCH },
	),
});
export type SwarmSpawnToolInput = Static<typeof SpawnSchema>;

const WorkerSchema = Type.Object({ worker: Type.String({ description: "The worker's name." }) });

const RemoveSchema = Type.Object({
	worker: Type.String({ description: "The worker's name." }),
	changes: Type.Optional(
		Type.Union([Type.Literal("land"), Type.Literal("discard")], {
			description: "Required when the worker has unlanded changes.",
		}),
	),
});

const EndSchema = Type.Object({
	summary: Type.String({ minLength: 1, description: "What the swarm did, for the user." }),
	unfinished: Type.Optional(
		Type.Array(Type.Integer({ minimum: 1 }), {
			description: "Numbers of tasks that were not finished. Every other open task is marked done.",
		}),
	),
});

const TasksSchema = Type.Object({
	tasks: Type.Array(
		Type.Object({
			id: Type.Optional(Type.Integer({ minimum: 1, description: "The task to change; leave it out to add one." })),
			title: Type.Optional(Type.String({ minLength: 1, description: "Required for a new task." })),
			worker: Type.Optional(Type.String({ description: "The worker that does it." })),
			status: Type.Optional(
				Type.Union([
					Type.Literal("pending"),
					Type.Literal("in_progress"),
					Type.Literal("done"),
					Type.Literal("cancelled"),
				]),
			),
		}),
		{ minItems: 1 },
	),
});
export type SwarmTasksToolInput = Static<typeof TasksSchema>;

const PostSchema = Type.Object({
	to: Type.Array(Type.String(), {
		minItems: 1,
		description: "Member names, coordinator, or all. Retired members cannot be addressed.",
	}),
	intent: Type.Union([Type.Literal("question"), Type.Literal("inform")], {
		description: "question wakes each recipient and expects a reply; inform waits for their next turn.",
	}),
	text: Type.String({ minLength: 1 }),
});
export type BoardPostToolInput = Static<typeof PostSchema>;

const ReadSchema = Type.Object({
	from: Type.Optional(Type.String({ description: "Author: a member name, coordinator, user or system." })),
	mentions: Type.Optional(Type.String({ description: "Posts addressed to this name." })),
	afterSeq: Type.Optional(Type.Integer({ minimum: 0, description: "Oldest first, after this post number." })),
	query: Type.Optional(Type.String({ description: "Case-insensitive text search." })),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: BOARD_READ_MAX_LIMIT, description: "Default 20." })),
});
export type BoardReadToolInput = Static<typeof ReadSchema>;

const ClaimSchema = Type.Object({
	paths: Type.Array(Type.String(), {
		minItems: 1,
		description: "Files or folders, relative to the shared directory.",
	}),
	release: Type.Optional(Type.Boolean({ description: "Release these claims instead." })),
});

/** What a swarm tool hands back to the model; failures are thrown as errors. */
export interface SwarmToolOutcome {
	readonly text: string;
	readonly details?: unknown;
}

export interface SwarmCoordinatorToolPort {
	/** `reportPhase` says what the call is busy with, one of SWARM_TOOL_PHASES. */
	spawn(
		input: SwarmSpawnToolInput,
		toolCallId: string,
		reportPhase?: (phase: string) => void,
	): Promise<SwarmToolOutcome>;
	tasks(input: SwarmTasksToolInput): SwarmToolOutcome;
	land(worker: string): Promise<SwarmToolOutcome>;
	remove(worker: string, changes: "land" | "discard" | undefined): Promise<SwarmToolOutcome>;
	end(summary: string, unfinished: readonly number[]): Promise<SwarmToolOutcome>;
	post(author: string, input: BoardPostToolInput): SwarmToolOutcome;
	read(input: BoardReadToolInput): SwarmToolOutcome;
}

export interface SwarmWorkerToolPort {
	post(author: string, input: BoardPostToolInput): SwarmToolOutcome;
	read(input: BoardReadToolInput): SwarmToolOutcome;
	claim(worker: string, paths: readonly string[], release: boolean): SwarmToolOutcome;
}

const SCOPES = ["conversation", "project"] as const;

function registration<T extends object>(
	tool: Omit<RuntimeToolDefinition<T>, "execute" | "label">,
	execute: (
		input: T,
		toolCallId: string,
		reportPhase?: (phase: string) => void,
	) => Promise<SwarmToolOutcome> | SwarmToolOutcome,
	modelOrder: number,
): CodingAgentRuntimeToolRegistration {
	const definition: RuntimeToolDefinition<T> = {
		...tool,
		label: tool.name,
		modelOrder,
		async execute({ input, toolCallId, reportPhase }) {
			const outcome = await execute(input as T, toolCallId, reportPhase);
			return { content: [{ type: "text", text: outcome.text }], details: outcome.details };
		},
	};
	return {
		tool: definition as unknown as RuntimeToolDefinition,
		scopeUse: SCOPES,
		category: "agent-control",
		modelOrder,
	};
}

/** Model order sits next to the subagent tools. */
const ORDER = 2_300;

export function createSwarmCoordinatorToolRegistrations(
	port: SwarmCoordinatorToolPort,
): readonly CodingAgentRuntimeToolRegistration[] {
	return [
		registration(
			{ name: SWARM_SPAWN_TOOL_NAME, description: SWARM_COORDINATOR_GUIDANCE, inputSchema: SpawnSchema },
			(input: SwarmSpawnToolInput, toolCallId, reportPhase) => port.spawn(input, toolCallId, reportPhase),
			ORDER,
		),
		registration(
			{
				name: SWARM_LAND_TOOL_NAME,
				description: [
					"Land a worker's changes in your directory as uncommitted changes.",
					"Your directory's latest state is synced into the worker's copy first; on conflict nothing lands and the worker is asked to resolve it.",
					"A worker that is still working lands once its turn ends.",
				].join("\n"),
				inputSchema: WorkerSchema,
			},
			(input: Static<typeof WorkerSchema>) => port.land(input.worker),
			ORDER + 1,
		),
		registration(
			{
				name: SWARM_REMOVE_TOOL_NAME,
				description:
					"Retire a worker for good. If it has unlanded changes, say whether to land them first or discard them (discarded changes are snapshotted and can be restored). Removing the last worker ends the swarm.",
				inputSchema: RemoveSchema,
			},
			(input: Static<typeof RemoveSchema>) => port.remove(input.worker, input.changes),
			ORDER + 2,
		),
		registration(
			{
				name: SWARM_END_TOOL_NAME,
				description:
					"End the swarm: every working worker stops and retires. If changes are still unlanded, the user decides what happens to them before the swarm ends.",
				inputSchema: EndSchema,
			},
			(input: Static<typeof EndSchema>) => port.end(input.summary, input.unfinished ?? []),
			ORDER + 3,
		),
		registration(
			{
				name: SWARM_TASKS_TOOL_NAME,
				description:
					"Keep the swarm's task list current: the user follows progress by it. Add, reassign, reword or cancel tasks, and mark a task done once you accept its result. A worker's next task moves to in_progress by itself when it starts working; none is marked done for you until swarm_end.",
				inputSchema: TasksSchema,
			},
			(input: SwarmTasksToolInput) => port.tasks(input),
			ORDER + 7,
		),
		boardPostRegistration((input) => port.post("coordinator", input)),
		boardReadRegistration((input) => port.read(input)),
	];
}

export function createSwarmWorkerToolRegistrations(
	worker: string,
	port: SwarmWorkerToolPort,
	options: { readonly claims: boolean },
): readonly CodingAgentRuntimeToolRegistration[] {
	return [
		boardPostRegistration((input) => port.post(worker, input)),
		boardReadRegistration((input) => port.read(input)),
		...(options.claims
			? [
					registration(
						{
							name: SWARM_CLAIM_TOOL_NAME,
							description:
								"Claim more files or folders before writing them in the shared directory, or release claims. Fails when another worker holds an overlapping claim, and names it.",
							inputSchema: ClaimSchema,
						},
						(input: Static<typeof ClaimSchema>) => port.claim(worker, input.paths, input.release === true),
						ORDER + 6,
					),
				]
			: []),
	];
}

function boardPostRegistration(post: (input: BoardPostToolInput) => SwarmToolOutcome) {
	return registration(
		{
			name: BOARD_POST_TOOL_NAME,
			description:
				"Post on the swarm board. Each recipient gets the post; a question wakes it and expects a reply, which comes back to you as a post. You need not post your turn's result: your final reply is sent to whoever asked.",
			inputSchema: PostSchema,
		},
		post,
		ORDER + 4,
	);
}

function boardReadRegistration(read: (input: BoardReadToolInput) => SwarmToolOutcome) {
	return registration(
		{
			name: BOARD_READ_TOOL_NAME,
			description: "Read the swarm board: whole posts, filtered by author, recipient, post number or text.",
			inputSchema: ReadSchema,
		},
		read,
		ORDER + 5,
	);
}
