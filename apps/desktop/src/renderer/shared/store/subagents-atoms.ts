import { type Atom, atom, type PrimitiveAtom, useAtomValue, type useStore } from "jotai";
import { useMemo } from "react";

/** Mirrors the validated Coding Agent subagent Session Extension snapshot. */
export interface SubagentTask {
	id: string;
	taskName: string;
	path: string;
	agentType: string;
	status: "queued" | "pending" | "running" | "completed" | "failed" | "interrupted";
	task: string;
	parentSessionId: string;
	originToolCallId?: string;
	sessionFile?: string;
	startedAt: number;
	endedAt?: number;
	finalText?: string;
	errorMessage?: string;
	generation: number;
	/** Children with a todo list mirror its progress (display only). */
	todoProgress?: { done: number; total: number };
	/** Human-readable one-line summary for UI display. */
	title?: string;
	/** Aggregate child token/cache/cost usage. Missing on legacy replay events. */
	usage?: {
		input: number;
		output: number;
		cacheRead: number;
		cacheWrite: number;
		costTotal: number;
	};
}

/** Display name for a subagent: human-readable title, falling back to the id. */
export function subagentDisplayName(task: SubagentTask): string {
	return task.title?.trim() || task.taskName;
}

const NO_SUBAGENTS: SubagentTask[] = [];
/** 每个会话的 atom 按 LRU 有界缓存；超出上限后最久未访问的会话在下次读取时按需重建。 */
export const SUBAGENT_SESSION_ATOM_CACHE_LIMIT = 256;
const subagentAtoms = new Map<string, PrimitiveAtom<SubagentTask[]>>();
const noSessionAtom: Atom<SubagentTask[]> = atom(() => NO_SUBAGENTS);

/**
 * 一个根会话的子代理，由 Coding Agent 扩展快照驱动。每个会话一个 atom：
 * 某个会话的子代理更新只通知订阅了它的组件，其他会话的组件不会重渲染。
 */
export function subagentsForSessionAtom(sessionId: string): PrimitiveAtom<SubagentTask[]> {
	const existing = subagentAtoms.get(sessionId);
	if (existing) {
		subagentAtoms.delete(sessionId);
		subagentAtoms.set(sessionId, existing);
		return existing;
	}
	const sessionAtom = atom(NO_SUBAGENTS);
	subagentAtoms.set(sessionId, sessionAtom);
	while (subagentAtoms.size > SUBAGENT_SESSION_ATOM_CACHE_LIMIT) {
		const oldest = subagentAtoms.keys().next().value;
		if (oldest === undefined) break;
		subagentAtoms.delete(oldest);
	}
	return sessionAtom;
}

export function useSessionSubagents(sessionId: string | null | undefined): SubagentTask[] {
	return useAtomValue(sessionId ? subagentsForSessionAtom(sessionId) : noSessionAtom);
}

/** 几个会话（团队工作区的各个成员）的子代理，只随这几个会话更新。 */
export function useSubagentsBySession(sessionIds: readonly string[]): ReadonlyMap<string, SubagentTask[]> {
	const key = sessionIds.join("\u0000");
	const combined = useMemo(() => {
		const ids = key ? key.split("\u0000") : [];
		return atom((get) => new Map(ids.map((id) => [id, get(subagentsForSessionAtom(id))] as const)));
	}, [key]);
	return useAtomValue(combined);
}

export function getSubagentsForSession(
	map: ReadonlyMap<string, SubagentTask[]>,
	sessionId: string | null | undefined,
): SubagentTask[] {
	if (!sessionId) return NO_SUBAGENTS;
	return map.get(sessionId) ?? NO_SUBAGENTS;
}

type FrameScheduler = (flush: () => void) => void;

const nextFrame: FrameScheduler = (flush) => {
	if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => flush());
	else setTimeout(flush, 16);
};

/**
 * 子代理快照的写入口：同一帧里同一会话的多次快照只保留最后一次，所有会话在下一帧一起写入 store。
 * 多个子代理同时运行时快照很密，逐条写入会让订阅者每帧重渲染好几次。
 */
export function createSubagentsPublisher(
	store: Pick<ReturnType<typeof useStore>, "set">,
	schedule: FrameScheduler = nextFrame,
): (sessionId: string, tasks: readonly SubagentTask[]) => void {
	const pending = new Map<string, SubagentTask[]>();
	const flush = () => {
		const updates = [...pending];
		pending.clear();
		for (const [sessionId, tasks] of updates) store.set(subagentsForSessionAtom(sessionId), tasks);
	};
	return (sessionId, tasks) => {
		if (pending.size === 0) schedule(flush);
		pending.set(sessionId, tasks.length > 0 ? [...tasks] : NO_SUBAGENTS);
	};
}

export function isSubagentActive(status: SubagentTask["status"]): boolean {
	return status === "queued" || status === "pending" || status === "running";
}
