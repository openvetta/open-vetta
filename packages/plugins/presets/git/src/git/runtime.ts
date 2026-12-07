import type {
	PluginAiApi,
	PluginCommandApi,
	PluginConversationApi,
	PluginFsApi,
	PluginI18nApi,
	PluginOfficialApi,
	PluginStorageApi,
	PluginUiApi,
} from "@vetta-org/plugin-sdk";
import type { GitTabProbe } from "./tab-visibility";

/**
 * Module Federation may duplicate this module across remote/host boundaries, so
 * shared mutable runtime state hangs on globalThis (see the host's plugin notes
 * about MF module singletons). Holds the command API and a refresh signal bus.
 */
/** Resize the activity panel that hosts the Git tab (px or "max"). */
export type PanelResizer = (width: number | "max") => void;

/** Bring the Git tab to the front, opening the activity panel if it is closed. */
export type PanelOpener = () => void;

interface GitRuntime {
	command: PluginCommandApi | null;
	fs: PluginFsApi | null;
	official: PluginOfficialApi | null;
	storage: PluginStorageApi | null;
	ai: PluginAiApi | null;
	ui: PluginUiApi | null;
	conversation: PluginConversationApi | null;
	i18n: PluginI18nApi | null;
	resizePanel: PanelResizer | null;
	openPanel: PanelOpener | null;
	refreshListeners: Set<() => void>;
	/** Tail of the serialized write chain (see {@link enqueueWrite}). */
	writeQueue: Promise<void>;
	/** Tail of the serialized snapshot chain (see {@link enqueueSnapshot}). */
	snapshotQueue: Promise<void>;
	/** Repository root → path of its private snapshot index. */
	snapshotIndexes: Map<string, string>;
	/** Non-git directory → its shadow snapshot repository; owned and typed by `snapshotRepo.ts`. */
	shadowRepos: Map<string, unknown>;
	/** Turn-review module state; owned and typed by `turnReview.ts`. */
	turnReview: unknown;
	/** Pending debounce timer for {@link emitRefreshSignal}. */
	refreshTimer: ReturnType<typeof setTimeout> | null;
	/** Subscribers to settings saves (see `settings.ts`). */
	settingsListeners: Set<(settings: unknown) => void>;
	/** Subscribers to "the user asked to commit now" requests from the turn card. */
	commitRequestListeners: Set<(root: string) => void>;
	/** cwd → Git 标签卡的探测结论（见 tab-visibility 的 probeGitTab）。 */
	gitTabProbes: Map<string, GitTabProbe>;
	/** 探测结论变化时的订阅者（标签栏依赖它重新解析）。 */
	gitTabProbeListeners: Set<() => void>;
}

const KEY = "__vettaGitPluginRuntime__";

function runtime(): GitRuntime {
	const g = globalThis as Record<string, unknown>;
	if (!g[KEY]) {
		g[KEY] = {
			command: null,
			fs: null,
			official: null,
			storage: null,
			ai: null,
			ui: null,
			conversation: null,
			i18n: null,
			resizePanel: null,
			openPanel: null,
			refreshListeners: new Set<() => void>(),
			writeQueue: Promise.resolve(),
			snapshotQueue: Promise.resolve(),
			snapshotIndexes: new Map<string, string>(),
			shadowRepos: new Map<string, unknown>(),
			turnReview: null,
			refreshTimer: null,
			settingsListeners: new Set<(settings: unknown) => void>(),
			commitRequestListeners: new Set<(root: string) => void>(),
			gitTabProbes: new Map<string, GitTabProbe>(),
			gitTabProbeListeners: new Set<() => void>(),
		} satisfies GitRuntime;
	}
	return g[KEY] as GitRuntime;
}

/**
 * Serialize a git *write* (add / restore / commit / checkout / push …) against
 * every other write in this process.
 *
 * Git takes `.git/index.lock` for any index-touching command and fails outright
 * when it is already held, so two concurrent writes are not slow — the loser
 * errors. Staging is click-frequency (unlike the old push/pull-only toolbar),
 * and the agent may be running git in the same repo, so writes queue here while
 * reads (status / diff) stay parallel and unthrottled.
 */
export function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
	const rt = runtime();
	// Run `task` whether the previous write resolved or rejected — one failure
	// must not wedge the queue.
	const result = rt.writeQueue.then(task, task);
	rt.writeQueue = result.then(
		() => undefined,
		() => undefined,
	);
	return result;
}

/**
 * Serialize turn snapshots. Each one runs `git add -A` against the same private
 * index, and git refuses a second writer while `<index>.lock` is held. Kept apart
 * from {@link enqueueWrite}: a first snapshot of a big repository can take
 * seconds, and the user's staging clicks should not wait behind it.
 */
export function enqueueSnapshot<T>(task: () => Promise<T>): Promise<T> {
	const rt = runtime();
	const result = rt.snapshotQueue.then(task, task);
	rt.snapshotQueue = result.then(
		() => undefined,
		() => undefined,
	);
	return result;
}

/** Repository root → private snapshot index path (see `turnSnapshot.ts`). */
export function snapshotIndexCache(): Map<string, string> {
	return runtime().snapshotIndexes;
}

/** Non-git directory → shadow snapshot repository (see `snapshotRepo.ts`). */
export function shadowRepoCache<T>(): Map<string, T> {
	return runtime().shadowRepos as Map<string, T>;
}

/** Lazily created slot for the turn-review module's state. */
export function turnReviewSlot<T>(create: () => T): T {
	const rt = runtime();
	if (rt.turnReview === null) rt.turnReview = create();
	return rt.turnReview as T;
}

export function setConversationApi(api: PluginConversationApi): void {
	runtime().conversation = api;
}

export function getConversationApi(): PluginConversationApi {
	const api = runtime().conversation;
	if (!api) throw new Error("Git plugin conversation API not initialized");
	return api;
}

export function setGitCommand(api: PluginCommandApi): void {
	runtime().command = api;
}

export function getGitCommand(): PluginCommandApi {
	const api = runtime().command;
	if (!api) throw new Error("Git plugin command API not initialized");
	return api;
}

export function setFsApi(api: PluginFsApi): void {
	runtime().fs = api;
}

export function getFsApi(): PluginFsApi {
	const api = runtime().fs;
	if (!api) throw new Error("Git plugin fs API not initialized");
	return api;
}

export function setStorageApi(api: PluginStorageApi): void {
	runtime().storage = api;
}

export function getStorageApi(): PluginStorageApi {
	const api = runtime().storage;
	if (!api) throw new Error("Git plugin storage API not initialized");
	return api;
}

export function setAiApi(api: PluginAiApi): void {
	runtime().ai = api;
}

export function getAiApi(): PluginAiApi {
	const api = runtime().ai;
	if (!api) throw new Error("Git plugin ai API not initialized");
	return api;
}

export function setUiApi(api: PluginUiApi): void {
	runtime().ui = api;
}

/**
 * Surface a failure as a host toast.
 *
 * Errors used to be drawn inside the panel, which cost permanent layout to a
 * transient event and gave the user no way to copy a hook's output. The host
 * toast formats the cause, adds a "copy stack" action and stays until dismissed.
 */
export function notifyError(message: string, error?: unknown): void {
	const ui = runtime().ui;
	if (!ui) return;
	ui.notify({ message, error, variant: "error" });
}

/** Surface a notice as a host toast (no-op before activation, as in tests). */
export function notifyInfo(message: string): void {
	runtime().ui?.notify({ message, variant: "info", durationMs: 0 });
}

export function setI18nApi(api: PluginI18nApi): void {
	runtime().i18n = api;
}

/** Translate outside React (toasts raised by background work). Falls back to the key. */
export function translate(key: string, params?: Record<string, string | number>): string {
	return runtime().i18n?.t(key, params) ?? key;
}

export function setOfficialApi(api: PluginOfficialApi): void {
	runtime().official = api;
}

export function getOfficialApi(): PluginOfficialApi {
	const api = runtime().official;
	if (!api) throw new Error("Git plugin official API not initialized");
	return api;
}

/**
 * Settings-change bus. Lives on the runtime for the same reason the rest does:
 * Module Federation may hand the settings page and the panel different copies of
 * a module, and a module-scoped Set would then never reach the other side.
 */
export function settingsListeners(): Set<(settings: unknown) => void> {
	return runtime().settingsListeners;
}

/** 缓存的探测结论；undefined = 尚未探测 / 已失效。 */
export function peekGitTabProbe(cwd: string): GitTabProbe | undefined {
	return runtime().gitTabProbes.get(cwd);
}

/** 订阅探测结论变化（标签卡显隐随它重算）。 */
export function onGitTabProbeChange(listener: () => void): () => void {
	const set = runtime().gitTabProbeListeners;
	set.add(listener);
	return () => set.delete(listener);
}

/** 写入探测结论并广播；结论未变时不广播，避免无意义的整栏重渲。 */
export function publishGitTabProbe(cwd: string, probe: GitTabProbe): void {
	const rt = runtime();
	if (rt.gitTabProbes.get(cwd) === probe) return;
	rt.gitTabProbes.set(cwd, probe);
	for (const listener of rt.gitTabProbeListeners) listener();
}

/**
 * 丢弃缓存结论。仓库是可变的：`git init` 与 agent 自己跑的命令都会让「不是仓库」
 * 变成「是仓库」，缓存必须能被显式作废，否则标签卡会一直沿用旧判断。
 */
export function invalidateGitTabProbe(cwd?: string): void {
	const rt = runtime();
	if (cwd === undefined) {
		if (rt.gitTabProbes.size === 0) return;
		rt.gitTabProbes.clear();
	} else if (!rt.gitTabProbes.delete(cwd)) {
		return;
	}
	for (const listener of rt.gitTabProbeListeners) listener();
}

/** Register the host-backed panel resizer (wired in activate from ctx.ui). */
export function setPanelResizer(resize: PanelResizer): void {
	runtime().resizePanel = resize;
}

/** Resize the activity panel (no-op until the resizer is registered). */
export function resizePanel(width: number | "max"): void {
	runtime().resizePanel?.(width);
}

export function setPanelOpener(open: PanelOpener): void {
	runtime().openPanel = open;
}

/**
 * Open the Git tab. Surfaces outside the panel (the turn card) must use this
 * rather than {@link resizePanel}: widening a panel that is showing some other
 * tab — or is closed — leaves the user staring at the wrong thing.
 */
export function openPanel(): void {
	runtime().openPanel?.();
}

/** Subscribe a panel to global refresh signals (turn-end, etc). Returns unsubscribe. */
export function onRefreshSignal(listener: () => void): () => void {
	const set = runtime().refreshListeners;
	set.add(listener);
	return () => set.delete(listener);
}

/** Debounce window for refresh signals: long enough to collapse a burst of writes. */
const REFRESH_DEBOUNCE_MS = 150;

/**
 * Fire a refresh signal to all mounted panels, coalescing bursts.
 *
 * A batch action (stage 12 files, commit-then-push) emits one signal per step,
 * and each signal costs every panel a full `git status` + diff-stat sweep. The
 * debounce turns the burst into a single reload once the dust settles.
 */
export function emitRefreshSignal(): void {
	const rt = runtime();
	if (rt.refreshTimer !== null) clearTimeout(rt.refreshTimer);
	rt.refreshTimer = setTimeout(() => {
		rt.refreshTimer = null;
		for (const listener of rt.refreshListeners) listener();
	}, REFRESH_DEBOUNCE_MS);
}

/**
 * Subscribe to commit requests raised elsewhere (the turn card's "commit this
 * turn"), so the commit box can take focus and draft a message for them.
 */
export function onCommitRequest(listener: (root: string) => void): () => void {
	const set = runtime().commitRequestListeners;
	set.add(listener);
	return () => set.delete(listener);
}

/** Ask the commit box for `root` to take over (it is the one that owns drafting). */
export function requestCommit(root: string): void {
	for (const listener of runtime().commitRequestListeners) listener(root);
}

