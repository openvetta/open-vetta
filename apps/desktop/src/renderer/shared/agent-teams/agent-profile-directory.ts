import { useLocalizedAgentProfiles } from "@shared/agent-teams/agent-profile-localization";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { AgentProfile } from "@/shared/agent-profiles";

/**
 * 智能体档案名录（模块级缓存）。
 *
 * 新会话页、自动化表单等会同时消费同一份名录：各自拉一次就会重复打 IPC，
 * 而且可能拿到不同时刻的列表、显示不一致的名字。这里合并同一时刻的请求并缓存最后一次结果，
 * 让后挂载的消费者先用缓存立即出内容。
 */
let cached: readonly AgentProfile[] | undefined;
let inflight: Promise<readonly AgentProfile[]> | undefined;
/** 每次主进程档案变更就推进一代，丢弃变更前发出的在途请求，避免旧列表覆盖新列表。 */
let generation = 0;

export interface AgentProfileDirectorySnapshot {
	readonly profiles: readonly AgentProfile[] | undefined;
	readonly loading: boolean;
	readonly error: Error | undefined;
}

const INITIAL_SNAPSHOT: AgentProfileDirectorySnapshot = {
	profiles: undefined,
	loading: false,
	error: undefined,
};

let snapshot: AgentProfileDirectorySnapshot = INITIAL_SNAPSHOT;
const profileListeners = new Set<() => void>();
const stateListeners = new Set<() => void>();
/** 主进程侧「档案已变」的订阅，整个模块共一份。 */
let unsubscribeChanged: (() => void) | undefined;

function toError(cause: unknown): Error {
	return cause instanceof Error ? cause : new Error(String(cause));
}

function updateSnapshot(next: AgentProfileDirectorySnapshot): void {
	if (next.profiles === snapshot.profiles && next.loading === snapshot.loading && next.error === snapshot.error) {
		return;
	}
	const profilesChanged = next.profiles !== snapshot.profiles;
	snapshot = next;
	for (const listener of [...stateListeners]) listener();
	if (profilesChanged) {
		for (const listener of [...profileListeners]) listener();
	}
}

/**
 * 跟随主进程的档案变更刷新缓存。
 *
 * 插件装卸与热重载会重铺插件贡献的智能体，而这份缓存活到页面卸载之前都不会过期——不听
 * 这条事件，新会话页会一直摆着上一版的智能体。
 */
function watchAgentProfiles(): void {
	if (unsubscribeChanged) return;
	unsubscribeChanged = window.vetta.agentProfiles.onChanged(() => {
		generation += 1;
		inflight = undefined;
		// 保留上一版列表直到新列表到达，避免同屏消费者短暂变空；新请求由 generation 标记为最新一代。
		updateSnapshot({ ...snapshot, loading: true, error: undefined });
		loadAgentProfiles().catch(() => {
			// 刷新失败就留着旧缓存：下一个消费者挂载时自然会重试。
		});
	});
}

export function cachedAgentProfiles(): readonly AgentProfile[] | undefined {
	return cached;
}

function getAgentProfileDirectorySnapshot(): AgentProfileDirectorySnapshot {
	return snapshot;
}

function subscribeAgentProfileDirectory(listener: () => void): () => void {
	watchAgentProfiles();
	stateListeners.add(listener);
	return () => {
		stateListeners.delete(listener);
	};
}

export function subscribeAgentProfiles(listener: () => void): () => void {
	watchAgentProfiles();
	profileListeners.add(listener);
	return () => {
		profileListeners.delete(listener);
	};
}

/** 拉取名录：已有在途请求时复用它，成功后更新缓存并通知订阅者。失败记录到快照，下次重试。 */
export function loadAgentProfiles(): Promise<readonly AgentProfile[]> {
	if (inflight) return inflight;
	const requestGeneration = generation;
	const request = window.vetta.agentProfiles
		.list()
		.then((profiles) => {
			if (requestGeneration === generation) {
				cached = profiles;
				updateSnapshot({ profiles, loading: false, error: undefined });
			}
			return profiles;
		})
		.catch((cause: unknown) => {
			if (requestGeneration === generation) {
				updateSnapshot({ ...snapshot, loading: false, error: toError(cause) });
			}
			throw cause;
		})
		.finally(() => {
			if (inflight === request) inflight = undefined;
		});
	inflight = request;
	updateSnapshot({ ...snapshot, loading: true, error: undefined });
	return request;
}

/** 仅供测试：清掉跨用例残留的缓存。 */
export function resetAgentProfileDirectoryForTest(): void {
	generation += 1;
	cached = undefined;
	inflight = undefined;
	snapshot = INITIAL_SNAPSHOT;
	profileListeners.clear();
	stateListeners.clear();
	unsubscribeChanged?.();
	unsubscribeChanged = undefined;
}

export interface AgentProfileDirectoryModel extends AgentProfileDirectorySnapshot {
	readonly retry: () => void;
}

/**
 * 订阅名录缓存与加载状态。`enabled: false` 时不触发请求也不订阅主进程事件，
 * 供不展示智能体选择器的表单（如审批）使用。
 */
export function useAgentProfileDirectory(options: { readonly enabled?: boolean } = {}): AgentProfileDirectoryModel {
	const enabled = options.enabled ?? true;
	const subscribe = useCallback(
		(listener: () => void) => (enabled ? subscribeAgentProfileDirectory(listener) : () => {}),
		[enabled],
	);
	const state = useSyncExternalStore(subscribe, getAgentProfileDirectorySnapshot, getAgentProfileDirectorySnapshot);
	useEffect(() => {
		if (!enabled) return;
		loadAgentProfiles().catch(() => {
			// 错误已写进快照，由展示层决定是否提示。
		});
	}, [enabled]);
	const retry = useCallback(() => {
		if (enabled) {
			loadAgentProfiles().catch(() => {
				// 错误已写进快照，由展示层决定是否提示。
			});
		}
	}, [enabled]);
	const profiles = useLocalizedAgentProfiles(state.profiles);
	return useMemo(
		() => ({
			profiles,
			loading: enabled && state.loading,
			error: state.error,
			retry,
		}),
		[profiles, enabled, retry, state.error, state.loading],
	);
}

/**
 * 订阅名录缓存的智能体档案。
 *
 * 加载失败静默：同屏的选择器已经有重试入口，不要为同一次失败在多处提示。
 */
export function useAgentProfiles(): readonly AgentProfile[] | undefined {
	return useAgentProfileDirectory().profiles;
}
