import type { SessionEvent } from "@vetta/runtime-core";
import {
	defineSessionExtensionEndpoint,
	defineSessionExtensionObservation,
} from "@vetta/runtime-core/session-extensions";
import type {
	BoardQuery,
	CoordinatorActivity,
	Landing,
	MemberTodo,
	Post,
	SwarmPhase,
	SwarmTask,
	VisibleState,
	WorkerKind,
} from "@vetta/runtime-swarm";

/**
 * 蜂群在协调者会话上的界面合同：内核状态经这里投影给宿主与渲染进程。
 * 工蜂的模型输出流不走这里；渲染进程只拿状态、帖子增量和按需打开的工蜂记录。
 * 读取与用户动作是会话提供给宿主调用的 endpoint（宿主经 invokeExtension 调用）。
 */
export const CODING_AGENT_SWARM_EXTENSION_ID = "coding-agent.swarm";

export type CodingAgentSwarmMemberCopy =
	| { readonly kind: "copy"; readonly copyKind: "git-worktree" | "clone" }
	| { readonly kind: "claims"; readonly paths: readonly string[] };

export interface CodingAgentSwarmMemberView {
	readonly name: string;
	readonly kind: WorkerKind;
	readonly title: string | null;
	/** 派出顺序；颜色、蜂巢格位与排序都由它推出。 */
	readonly colorIndex: number;
	readonly hiveSlot: number;
	readonly state: VisibleState;
	readonly unlandedChanges: boolean;
	/** 工作副本里等待落地的文件数；没有未落地改动时为 0。 */
	readonly unlandedFileCount: number;
	readonly verified: boolean;
	readonly todoProgress: { readonly done: number; readonly total: number } | null;
	/** 工蜂自己的待办清单；老记录只有 todoProgress，这里为空。 */
	readonly todos: readonly MemberTodo[];
	readonly costTotal: number;
	readonly model: string | null;
	/** 工蜂记录文件；界面按需用只读查看器打开。 */
	readonly sessionFile: string | null;
	readonly workingCopy: CodingAgentSwarmMemberCopy | null;
	readonly spawnedAt: number;
}

/** A swarm this session ran before the current one; its view and board are read on demand. */
export interface CodingAgentEarlierSwarm {
	readonly swarmId: string;
	readonly startedAt: number;
	readonly endedAt: number;
	readonly goal: string | null;
	readonly tasks: readonly SwarmTask[];
	readonly workerCount: number;
}

export interface CodingAgentSwarmView {
	readonly swarmId: string;
	/** 派出第一个工蜂的工具调用 id；时间线把蜂群卡片挂在这次调用下。 */
	readonly originToolCallId: string | null;
	/** 蜂群的目标，一句话；蜂后没写（或老记录）时为 null。 */
	readonly goal: string | null;
	/** 蜂后排的任务，按写下的顺序；老记录为空。 */
	readonly tasks: readonly SwarmTask[];
	/** 蜂群开始的时间；界面用它给蜂群起名，在多个蜂群之间切换。 */
	readonly startedAt: number;
	readonly phase: SwarmPhase;
	readonly coordinator: CoordinatorActivity;
	/** 全部成员，含已退役，按派出顺序。 */
	readonly members: readonly CodingAgentSwarmMemberView[];
	readonly costTotal: number;
	/** 有工蜂运行过后台命令（可能调用外部 agent），costTotal 可能不含外部 agent 的费用。 */
	readonly mayExcludeExternalCost: boolean;
	/** 未退役工蜂等待落地的文件总数。 */
	readonly unlandedFileCount: number;
	/** 板上最新帖子序号；界面据此判断帖子增量是否连续，不连续就重新分页读取。 */
	readonly lastPostSeq: number;
	readonly landings: readonly Landing[];
	/** 本会话更早跑过的蜂群，旧的在前；界面据此提供切换，按需读取。 */
	readonly earlierSwarms: readonly CodingAgentEarlierSwarm[];
}

/** 蜂群状态变化时推送整份视图（不含帖子）。结束后仍推送（phase 为 ended），只有会话没有过蜂群时才是 null。 */
export const CODING_AGENT_SWARM_VIEW_OBSERVATION = defineSessionExtensionObservation<CodingAgentSwarmView | null>(
	CODING_AGENT_SWARM_EXTENSION_ID,
	"view",
);

/** 新帖子只推增量，按序号递增。 */
export const CODING_AGENT_SWARM_POSTS_OBSERVATION = defineSessionExtensionObservation<readonly Post[]>(
	CODING_AGENT_SWARM_EXTENSION_ID,
	"posts",
);

export const CODING_AGENT_SWARM_READ_VIEW = defineSessionExtensionEndpoint<void, CodingAgentSwarmView | null>(
	CODING_AGENT_SWARM_EXTENSION_ID,
	"read-view",
);

/** 更早一个蜂群的最终视图与全部帖子，只读回看用。 */
export interface CodingAgentEarlierSwarmRecord {
	readonly view: CodingAgentSwarmView;
	readonly posts: readonly Post[];
}

export const CODING_AGENT_SWARM_READ_EARLIER = defineSessionExtensionEndpoint<
	{ readonly swarmId: string },
	CodingAgentEarlierSwarmRecord | null
>(CODING_AGENT_SWARM_EXTENSION_ID, "read-earlier");

export const CODING_AGENT_SWARM_BOARD_PAGE = defineSessionExtensionEndpoint<
	BoardQuery,
	{ readonly posts: readonly Post[]; readonly hasMore: boolean }
>(CODING_AGENT_SWARM_EXTENSION_ID, "board-page");

export type CodingAgentSwarmActionResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** 用户在输入框 @工蜂 私下下指示。 */
export const CODING_AGENT_SWARM_DIRECT_MESSAGE = defineSessionExtensionEndpoint<
	{ readonly worker: string; readonly text: string },
	CodingAgentSwarmActionResult
>(CODING_AGENT_SWARM_EXTENSION_ID, "direct-message");

/**
 * 用户结束蜂群。没有未落地改动时直接结束；有则按 choice 处理：
 * land-all 全部落地、discard-all 存快照后全部丢弃、per-worker 逐个给出。
 */
export type CodingAgentSwarmEndChoice =
	| { readonly kind: "land-all" }
	| { readonly kind: "discard-all" }
	| { readonly kind: "per-worker"; readonly decisions: Readonly<Record<string, "land" | "discard">> };

export const CODING_AGENT_SWARM_END = defineSessionExtensionEndpoint<
	{ readonly choice?: CodingAgentSwarmEndChoice },
	| CodingAgentSwarmActionResult
	| { readonly ok: false; readonly error: "needs-user-choice"; readonly workers: readonly string[] }
>(CODING_AGENT_SWARM_EXTENSION_ID, "end");

/** 应用重启后，蜂群处于暂停：用户选继续（唤醒没做完的工蜂）或结束。 */
export const CODING_AGENT_SWARM_RESUME_AFTER_RESTART = defineSessionExtensionEndpoint<
	{ readonly decision: "continue" | "end" },
	CodingAgentSwarmActionResult
>(CODING_AGENT_SWARM_EXTENSION_ID, "resume-after-restart");

export const CODING_AGENT_SWARM_UNDO_LANDING = defineSessionExtensionEndpoint<
	{ readonly landingId: string },
	CodingAgentSwarmActionResult
>(CODING_AGENT_SWARM_EXTENSION_ID, "undo-landing");

/**
 * The host asks before a worker's session first uses a persistent browser profile in a turn; the
 * answer comes once the worker holds it for the rest of the turn (core-model.md「共享资源」).
 */
export const CODING_AGENT_SWARM_HOLD_BROWSER_PROFILE = defineSessionExtensionEndpoint<
	{ readonly workerSessionId: string; readonly namespace: string; readonly profileId: string },
	CodingAgentSwarmActionResult
>(CODING_AGENT_SWARM_EXTENSION_ID, "hold-browser-profile");

export const CODING_AGENT_SWARM_RESTORE_DISCARD = defineSessionExtensionEndpoint<
	{ readonly landingId: string },
	CodingAgentSwarmActionResult
>(CODING_AGENT_SWARM_EXTENSION_ID, "restore-discard");

function isObservation(
	event: SessionEvent,
	name: string,
): event is Extract<SessionEvent, { type: "session.extension" }> {
	return (
		event.type === "session.extension" &&
		event.extensionId === CODING_AGENT_SWARM_EXTENSION_ID &&
		event.event === name
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 宿主边界读取蜂群视图；undefined 表示不是这个观察，null 表示会话没有蜂群。 */
export function readCodingAgentSwarmViewObservation(event: SessionEvent): CodingAgentSwarmView | null | undefined {
	if (!isObservation(event, CODING_AGENT_SWARM_VIEW_OBSERVATION.event)) return undefined;
	const payload = event.payload;
	if (payload === null) return null;
	if (
		!isRecord(payload) ||
		typeof payload.swarmId !== "string" ||
		!isRecord(payload.phase) ||
		!Array.isArray(payload.members) ||
		typeof payload.lastPostSeq !== "number"
	) {
		return undefined;
	}
	return payload as unknown as CodingAgentSwarmView;
}

export function readCodingAgentSwarmPostsObservation(event: SessionEvent): readonly Post[] | undefined {
	if (!isObservation(event, CODING_AGENT_SWARM_POSTS_OBSERVATION.event)) return undefined;
	const payload = event.payload;
	if (!Array.isArray(payload) || !payload.every((post) => isRecord(post) && typeof post.seq === "number")) {
		return undefined;
	}
	return payload as readonly Post[];
}
