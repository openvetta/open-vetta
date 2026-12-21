import type { SessionExecutionMode } from "@vetta/runtime-core";
import type { WorkerKind } from "@vetta/runtime-swarm";
import { CODING_AGENT_ASK_USER_QUESTION_TOOL_NAME } from "../../features/ask-user-question/index.js";
import type {
	CodingAgentSubagentProfile,
	CodingAgentSubagentSkillPolicy,
	CodingAgentSwarmAgentProfile,
} from "../contracts/index.js";
import { SANDBOX_WORKER_NOTE } from "./swarm-tool-text.js";

/**
 * Worker types are built in (core-model.md「工蜂」). Every worker starts from a clean context that
 * holds its brief, inherits the coordinator's execution mode, and cannot reach the user, start
 * agents or write global state.
 */

/** Tools no worker gets, whatever it inherits: the user, other agents, long-term memory, global writes. */
export const SWARM_WORKER_DENIED_TOOL_NAMES: readonly string[] = [
	CODING_AGENT_ASK_USER_QUESTION_TOOL_NAME,
	"memory",
	"kb_write_page",
	"spawn_agent",
	"dispatch_workflows",
	"wait_agent",
	"list_agents",
	"interrupt_agent",
	"send_message",
	"followup_task",
	"report_to_parent",
	"swarm_spawn",
	"swarm_land",
	"swarm_remove",
	"swarm_end",
];

/** The command tools stay: the worker's gate lets through only Plan mode's read-only commands. */
const READ_TOOLS = [
	"read",
	"grep",
	"glob",
	"find",
	"ls",
	"dir_tree",
	"current_time",
	"todo",
	"invoke_skill",
	"bash",
	"shell",
];
/** A verifier also reads background command output; it reports problems instead of fixing them. */
const VERIFIER_TOOLS = [...READ_TOOLS, "task_output"];

export type SwarmWorkerWorkspace =
	| { readonly kind: "copy"; readonly cwd: string }
	| { readonly kind: "claims"; readonly cwd: string }
	| { readonly kind: "shared"; readonly cwd: string };

export interface SwarmWorkerIdentity {
	readonly name: string;
	readonly kind: WorkerKind;
	/** The execution mode the worker session opens with and keeps; it never changes mid-session. */
	readonly executionMode?: SessionExecutionMode | undefined;
	readonly workspace: SwarmWorkerWorkspace;
}

/**
 * An agent profile adds its persona and narrows skills and MCP servers to its own; the worker's
 * type still decides the tools, so a read-only worker stays read-only whatever the profile allows.
 */
export function swarmWorkerProfile(
	identity: SwarmWorkerIdentity,
	agentProfile?: CodingAgentSwarmAgentProfile,
): CodingAgentSubagentProfile {
	const skillPolicy: CodingAgentSubagentSkillPolicy = agentProfile?.skills
		? { mode: "allow", names: agentProfile.skills }
		: { mode: "inherit" };
	const base = {
		skillPolicy,
		contextPolicy: { mode: "fresh" },
		todoPolicy: { mode: "enabled" },
		workspacePolicy: { mode: "shared" },
		systemPromptAddon: agentProfile
			? `${agentProfile.systemPrompt}\n\n${swarmWorkerPrompt(identity)}`
			: swarmWorkerPrompt(identity),
	} as const;
	if (identity.kind === "general") {
		return {
			...base,
			toolPolicy: { mode: "inherit" },
			mcpPolicy: agentProfile?.mcpServers
				? { mode: "allow", serverNames: agentProfile.mcpServers }
				: { mode: "inherit" },
		};
	}
	return {
		...base,
		toolPolicy: {
			mode: "activation",
			activation: { mode: "explicit", toolNames: identity.kind === "verifier" ? VERIFIER_TOOLS : READ_TOOLS },
		},
		mcpPolicy: { mode: "none" },
	};
}

export function describeMissingAgentProfile(agentProfileId: string): string {
	return `No agent profile has the id "${agentProfileId}". Check the id, or spawn the worker without agentProfile.`;
}

/** contracts.md「工蜂（系统提示附加段）」. */
export function swarmWorkerPrompt(identity: SwarmWorkerIdentity): string {
	return [
		`You are @${identity.name}, a ${identity.kind} worker in a Vetta swarm. The coordinator, @coordinator, split the user's task among its workers and gave you a brief.`,
		"",
		"## How the swarm works",
		"- Your context holds only your brief and the board posts addressed to you (shown as <board_post>). You cannot see the coordinator's conversation.",
		`- ${workspaceLine(identity)}`,
		"- Your final reply each turn goes back automatically to whoever asked you, so write it as a complete report that stands on its own: what you did, what you found, files changed, checks run. When your changes are ready, say they can be landed.",
		"- Use board_post to ask or tell other members, and board_read to look through the whole board. A question wakes its recipients; an inform waits for their next turn. Do not post your turn's result: the reply is sent for you.",
		"- Anything that needs the user's decision goes to @coordinator as a question. You cannot ask the user directly.",
		"- You cannot start agents. Long-term memory is read-only for you: put anything worth keeping in your reply.",
		...(identity.executionMode === "sandbox" ? [`- ${SANDBOX_WORKER_NOTE}`] : []),
	].join("\n");
}

function workspaceLine(identity: SwarmWorkerIdentity): string {
	switch (identity.kind) {
		case "readonly":
			return `You read the coordinator's directory at ${identity.workspace.cwd}. You are read-only: do not change files.`;
		case "verifier":
			return `You read the coordinator's directory at ${identity.workspace.cwd} and the working copies of the workers you check. To run tests or checks on a worker's changes, run them inside its working copy by starting the command with \`cd <copy> &&\`; anywhere else only read-only commands run. Do not fix what you find: post each problem to the worker that owns it, naming it with @. Changing a copy voids any verdict on it.`;
		case "general":
			return identity.workspace.kind === "copy"
				? `You work in your own working copy of the coordinator's directory at ${identity.workspace.cwd}. Change files only here; the coordinator reviews your changes and lands them.`
				: `No separate copy could be made, so you work in the coordinator's directory at ${identity.workspace.cwd}, shared with other workers. Before writing a file or folder, claim it with swarm_claim; release claims you no longer need.`;
	}
}

/** contracts.md「协调者」, carried by `swarm_spawn`'s description so it reaches the model only with the tool. */
export const SWARM_COORDINATOR_GUIDANCE = [
	"Start or grow a swarm: workers that run in parallel and coordinate on a shared board.",
	"",
	"Use a swarm when the task needs several agents working in parallel or talking to each other; for one small delegated job use a subagent instead. Once a swarm runs you become its read-only coordinator: you no longer write files, run commands with side effects or use MCP tools; workers make every change.",
	"- Kinds: general (reads and writes, in its own working copy), readonly (research), verifier (reads diffs, runs tests, reports problems to the author).",
	"- Each brief must stand alone: workers cannot see this conversation. Put every fact, constraint and expected output in it.",
	"- Workers' replies reach you as board posts on their own. Do not poll or wait; end your turn and you are woken when something arrives.",
	"- Landing is your call: read the worker's diff, send a verifier when it is worth it, then swarm_land.",
	"- When the work is done, call swarm_end with a summary for the user.",
	"- Do not assume any external agent CLI is installed; use one only when the user or a skill names it.",
].join("\n");
