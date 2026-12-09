/**
 * 本地模型目录（models.json）的重新校验策略。
 *
 * 纯逻辑、无 React / 无 IPC 依赖：调用方注入加载与写入函数，这里只负责
 * 「什么时候该重新拉取」——TTL 判定、并发去重、失败冷却、手动失效。
 */

export interface ModelCatalogSyncDeps<TLocal> {
	now: () => number;
	/** 数据在多久内视为新鲜，期间的非 force 重新校验直接跳过 */
	ttlMs?: number;
	/** 拉取失败后的最短重试间隔，避免异常时每次 focus 都打一次 */
	errorCooldownMs?: number;
	loadLocal: () => Promise<TLocal>;
	applyLocal: (value: TLocal) => void;
	onError?: (error: unknown) => void;
}

export interface RevalidateOptions {
	/** 忽略 TTL 强制拉取（设置页保存后、文件外部改动等确定已变更的时机） */
	force?: boolean;
}

export interface ModelCatalogSync {
	revalidate: (options?: RevalidateOptions) => Promise<void>;
	/** 标记已过期：下一次 revalidate 必定重新拉取 */
	invalidate: () => void;
	/** 清空新鲜度记录 */
	reset: () => void;
}

const DEFAULT_TTL_MS = 60_000;
const DEFAULT_ERROR_COOLDOWN_MS = 10_000;

interface SyncState {
	/** 上次成功拉取的时刻，null 表示从未成功 */
	freshAt: number | null;
	/** 上次失败的时刻，用于冷却 */
	failedAt: number | null;
	inFlight: Promise<void> | null;
}

function createSyncState(): SyncState {
	return { freshAt: null, failedAt: null, inFlight: null };
}

export function createModelCatalogSync<TLocal>(deps: ModelCatalogSyncDeps<TLocal>): ModelCatalogSync {
	const ttlMs = deps.ttlMs ?? DEFAULT_TTL_MS;
	const errorCooldownMs = deps.errorCooldownMs ?? DEFAULT_ERROR_COOLDOWN_MS;
	let state = createSyncState();

	function shouldSkip(force: boolean, now: number): boolean {
		if (force) return false;
		if (state.freshAt !== null && now - state.freshAt < ttlMs) return true;
		if (state.failedAt !== null && now - state.failedAt < errorCooldownMs) return true;
		return false;
	}

	function revalidate(options?: RevalidateOptions): Promise<void> {
		const force = options?.force ?? false;
		// 并发去重：同时只有一个请求在飞，force 也复用它——正在飞的这一次拿到的就是最新数据。
		if (state.inFlight) return state.inFlight;
		if (shouldSkip(force, deps.now())) return Promise.resolve();

		const task = deps
			.loadLocal()
			.then((value) => {
				deps.applyLocal(value);
				state.freshAt = deps.now();
				state.failedAt = null;
			})
			.catch((error: unknown) => {
				// 失败不刷新 freshAt：旧数据继续展示，冷却结束后再试。
				state.failedAt = deps.now();
				deps.onError?.(error);
			})
			.finally(() => {
				state.inFlight = null;
			});
		state.inFlight = task;
		return task;
	}

	return {
		revalidate,
		invalidate: () => {
			state.freshAt = null;
			state.failedAt = null;
		},
		reset: () => {
			state = createSyncState();
		},
	};
}
