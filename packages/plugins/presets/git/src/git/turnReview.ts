import type { ConversationEvent } from "@vetta-org/plugin-sdk";
import { emitRefreshSignal, turnReviewSlot } from "./runtime";
import type { TurnReviewScope } from "./settings";
import { loadSettings, onSettingsChanged } from "./settings";
import { forgetShadowRepo, ShadowRepoDisabled, resolveSnapshotRepo, type SnapshotRepo } from "./snapshotRepo";
import {
	classifyTurnPaths,
	selectTurnRecords,
	sourceOfChange,
	type ToolCallRecord,
	writesFiles,
} from "./turnAttribution";
import type { TurnFileChange } from "./turnSnapshot";
import {
	applyTreeToPaths,
	diffSnapshots,
	pathChanges,
	pathsChangedSince,
	releaseSnapshots,
	snapshotWorktree,
	touchedPaths,
} from "./turnSnapshot";
import { loadSavedReviews, saveReviews } from "./turnReviewStore";

/**
 * What the last agent turn changed in a working directory, and what the user is
 * doing about it: files put back, line comments waiting to be sent.
 *
 * Owned here rather than by the turn card, so the card, the panel's review view
 * and the conversation-event wiring in `activate` all read one source. State is
 * keyed by conversation cwd and survives session switches and remounts; it is
 * also saved to plugin storage (see `turnReviewStore`) and read back on start,
 * so an app restart does not take the card and the review view with it.
 */

/** Batch saves: typing a note or toggling several files writes the file once. */
const SAVE_DEBOUNCE_MS = 300;

/**
 * How long the tool hooks may hold a tool call for its snapshot (see
 * `turnLedger`). A snapshot that took longer may have let the tool start
 * before it was taken, so the call's changes are recorded as unknown.
 */
export const TOOL_SNAPSHOT_BUDGET_MS = 9_000;

/** Tool calls remembered at most, and for how long: only a running turn reads them. */
const LEDGER_MAX = 1_000;
const LEDGER_TTL_MS = 60 * 60 * 1000;

/** Which side of a diff a comment points at: the new text, or text the turn removed. */
export type ReviewSide = "additions" | "deletions";

export interface ReviewComment {
	id: string;
	/** Destination path of the change the comment belongs to. */
	path: string;
	side: ReviewSide;
	/** Inclusive line range on `side`'s numbering. */
	start: number;
	end: number;
	body: string;
	/** The lines the comment covers, captured when it was written. */
	excerpt: string[];
}

export interface TurnReview {
	cwd: string;
	/** Where the snapshots live: the project's Git repository, or a shadow one. */
	repo: SnapshotRepo;
	/** Snapshot tree from before the turn. */
	before: string;
	/** Snapshot tree from after the turn. */
	after: string;
	files: TurnFileChange[];
	additions: number;
	deletions: number;
	/** `TurnFileChange.path`s whose content is currently put back to `before`. */
	reverted: ReadonlySet<string>;
	comments: readonly ReviewComment[];
	/** Free-form remark sent along with the line comments. */
	note: string;
	/**
	 * Some of the turn's tool calls left no record of what they changed, so files
	 * no tool claimed are listed as the turn's own instead of someone else's.
	 */
	unverified: boolean;
}

interface Snapshot {
	repo: SnapshotRepo;
	tree: string;
}

interface PendingTurn {
	cwd: string;
	before: Promise<Snapshot | null>;
	startedAt: number;
	/** Session id of the conversation the turn runs in. */
	session: string | null;
	/** File-writing tool calls the conversation reported during the turn. */
	calls: Set<string>;
}

/** One tool call bracketed by snapshots; `before` is null when it could not be taken in time. */
interface LedgerEntry {
	record: ToolCallRecord;
	cwd: string;
	before: Snapshot | null;
}

interface ReviewState {
	reviews: Map<string, TurnReview>;
	listeners: Set<() => void>;
	activeCwd: string | null;
	activeSession: string | null;
	pending: PendingTurn | null;
	/**
	 * Tool calls of every session, keyed by session and call id. Only consulted
	 * once tool hooks are registered (`ledgerActive`); without them every file a
	 * turn changed counts as the turn's own, as before attribution existed.
	 */
	ledger: Map<string, LedgerEntry>;
	ledgerActive: boolean;
	/** Latest snapshot known per cwd: the fallback baseline when turn-start was missed. */
	lastKnown: Map<string, Promise<Snapshot | null>>;
	reviewRequests: Set<() => void>;
	/** Latest unanswered "show the review" request; the panel may not be mounted yet. */
	pendingRequest: { cwd: string; path: string | null } | null;
	nextCommentId: number;
	/** cwds whose review this process set or cleared, and when; saved reviews never override them. */
	changedAt: Map<string, number>;
	saveTimer: ReturnType<typeof setTimeout> | null;
	/** Tail of the save chain, so two saves never interleave their read-modify-write. */
	saving: Promise<void>;
	hydration: Promise<void> | null;
	/** Where turns are snapshotted, from the settings page. */
	scope: TurnReviewScope;
	/** Settles once the saved scope is known; snapshots wait for it so an "off" is never missed. */
	scopeLoaded: Promise<void>;
}

function state(): ReviewState {
	return turnReviewSlot<ReviewState>(() => ({
		reviews: new Map(),
		listeners: new Set(),
		activeCwd: null,
		activeSession: null,
		pending: null,
		ledger: new Map(),
		ledgerActive: false,
		lastKnown: new Map(),
		reviewRequests: new Set(),
		pendingRequest: null,
		nextCommentId: 1,
		changedAt: new Map(),
		saveTimer: null,
		saving: Promise.resolve(),
		hydration: null,
		scope: "all",
		scopeLoaded: Promise.resolve(),
	}));
}

function scheduleSave(): void {
	const s = state();
	if (s.saveTimer !== null) clearTimeout(s.saveTimer);
	s.saveTimer = setTimeout(() => {
		s.saveTimer = null;
		const reviews = new Map(s.reviews);
		const changedAt = new Map(s.changedAt);
		s.saving = s.saving.then(() => saveReviews(reviews, changedAt));
	}, SAVE_DEBOUNCE_MS);
}

function publish(cwd: string, review: TurnReview | null): void {
	const s = state();
	// Marked even when there was nothing to clear: a turn that started here must
	// not have an older saved review resurrected under it by a late hydration.
	s.changedAt.set(cwd, Date.now());
	if (review) s.reviews.set(cwd, review);
	else if (!s.reviews.delete(cwd)) return;
	scheduleSave();
	for (const listener of s.listeners) listener();
}

function allowedIn(scope: TurnReviewScope, repo: SnapshotRepo): boolean {
	return scope === "all" || (scope === "git" && repo.kind === "repo");
}

/**
 * Follow the settings page: snapshot every directory, Git repositories only, or
 * nothing. Reviews the new scope no longer covers disappear at once, together
 * with the baselines they would have been compared against.
 */
export function setTurnReviewScope(scope: TurnReviewScope): void {
	const s = state();
	s.scope = scope;
	for (const [cwd, review] of [...s.reviews]) {
		if (allowedIn(scope, review.repo)) continue;
		s.lastKnown.delete(cwd);
		publish(cwd, null);
	}
	if (scope === "off") s.lastKnown.clear();
}

/**
 * Read the scope setting and saved reviews back (once per process; wired from
 * `activate`), then follow scope changes. A directory whose review already
 * changed in this process keeps the newer state.
 */
export function hydrateTurnReviews(): Promise<void> {
	const s = state();
	if (!s.hydration) {
		s.scopeLoaded = loadSettings().then((settings) => setTurnReviewScope(settings.turnReview));
		onSettingsChanged((settings) => setTurnReviewScope(settings.turnReview));
		s.hydration = Promise.all([loadSavedReviews(), s.scopeLoaded]).then(([saved]) => {
			let added = false;
			for (const [cwd, review] of saved) {
				if (s.changedAt.has(cwd) || s.reviews.has(cwd) || !allowedIn(s.scope, review.repo)) continue;
				s.reviews.set(cwd, review);
				added = true;
				for (const comment of review.comments) {
					const n = Number(/^c(\d+)$/.exec(comment.id)?.[1]);
					if (n >= s.nextCommentId) s.nextCommentId = n + 1;
				}
			}
			if (added) for (const listener of s.listeners) listener();
		});
	}
	return s.hydration;
}

/** Test hook: resolves once pending saves have been written. */
export async function flushTurnReviewSaves(): Promise<void> {
	const s = state();
	if (s.saveTimer !== null) {
		clearTimeout(s.saveTimer);
		s.saveTimer = null;
		const reviews = new Map(s.reviews);
		const changedAt = new Map(s.changedAt);
		s.saving = s.saving.then(() => saveReviews(reviews, changedAt));
	}
	await s.saving;
}

function update(cwd: string, change: (review: TurnReview) => TurnReview): void {
	const current = state().reviews.get(cwd);
	if (current) publish(cwd, change(current));
}

/**
 * A review's files as the card and the review view show them, sorted by path:
 * `listed` are this conversation's (wholly or mixed), `others` were changed only
 * by something else, and `revertable` are what "revert all" and "commit this
 * turn" act on. Mixed files are left to one-by-one handling, since putting one
 * back also undoes what the other writer did to it.
 */
export function turnFileGroups(review: TurnReview): {
	listed: TurnFileChange[];
	others: TurnFileChange[];
	revertable: TurnFileChange[];
} {
	const sorted = [...review.files].sort((a, b) => a.path.localeCompare(b.path));
	const listed = sorted.filter((file) => file.source !== "other");
	return {
		listed,
		others: sorted.filter((file) => file.source === "other"),
		revertable: listed.filter((file) => !file.source && !file.skipped && !review.reverted.has(file.path)),
	};
}

export function getTurnReview(cwd: string | null | undefined): TurnReview | null {
	return cwd ? (state().reviews.get(cwd) ?? null) : null;
}

/** Subscribe to review changes (for `useSyncExternalStore`). */
export function subscribeTurnReviews(listener: () => void): () => void {
	const listeners = state().listeners;
	listeners.add(listener);
	return () => listeners.delete(listener);
}

async function takeSnapshot(cwd: string): Promise<Snapshot | null> {
	const s = state();
	await s.scopeLoaded;
	if (s.scope === "off") return null;
	try {
		const repo = await resolveSnapshotRepo(cwd, { allowShadow: s.scope === "all" });
		if (!repo) return null;
		return { repo, tree: await snapshotWorktree(repo) };
	} catch {
		// Snapshots are best effort: a failure costs the review of one turn, never the turn.
		// The shadow repository may have been deleted from Settings → Storage: reopen it next time.
		forgetShadowRepo(cwd);
		return null;
	}
}

/** Take the turn's tool records out of the ledger; null when attribution is off. */
function takeTurnRecords(turn: PendingTurn | null): ReturnType<typeof selectTurnRecords> | null {
	const s = state();
	if (!s.ledgerActive || !turn) return null;
	const entries = [...s.ledger.values()];
	const selected = selectTurnRecords(
		entries.map((entry) => entry.record),
		{ session: turn.session, since: turn.startedAt, calls: turn.calls },
	);
	const taken = new Set(selected.records);
	for (const [key, entry] of s.ledger) if (taken.has(entry.record)) s.ledger.delete(key);
	return selected;
}

/** Mark each file with who changed it; files no tool of the turn touched stay listed only for reference. */
async function attributeFiles(
	repo: SnapshotRepo,
	before: string,
	after: string,
	files: TurnFileChange[],
	selected: ReturnType<typeof selectTurnRecords> | null,
): Promise<{ files: TurnFileChange[]; unverified: boolean }> {
	if (!selected) return { files, unverified: false };
	let sources: Map<string, "turn" | "mixed" | "other">;
	try {
		sources = classifyTurnPaths(await pathChanges(repo, before, after), selected.records);
	} catch {
		return { files, unverified: true };
	}
	const unverified = !selected.complete;
	return {
		unverified,
		files: files.map((file) => {
			const source = sourceOfChange(sources, file.path, file.origPath);
			// A tool call left no record: what no record claims may still be the turn's.
			if (source === "turn" || (source === "other" && unverified)) return file;
			return { ...file, source };
		}),
	};
}

/** Trees of tool calls still running; a shadow store must not prune them under the call. */
function runningTrees(repo: SnapshotRepo): string[] {
	const trees: string[] = [];
	for (const entry of state().ledger.values()) {
		if (entry.before && entry.record.changes === null && sameRepo(entry.before.repo, repo)) trees.push(entry.before.tree);
	}
	return trees;
}

async function finishTurn(cwd: string, beforePromise: Promise<Snapshot | null>, turn: PendingTurn | null): Promise<void> {
	const records = takeTurnRecords(turn);
	const afterPromise = takeSnapshot(cwd);
	state().lastKnown.set(cwd, afterPromise);
	const [before, after] = await Promise.all([beforePromise, afterPromise]);
	// A newer turn has started meanwhile; its own end will publish.
	if (state().pending?.cwd === cwd) return;
	if (!before || !after || !sameRepo(before.repo, after.repo)) {
		publish(cwd, null);
		return;
	}
	let changed: TurnFileChange[];
	try {
		changed = await diffSnapshots(after.repo, before.tree, after.tree);
	} catch {
		changed = [];
	}
	const { files, unverified } = await attributeFiles(after.repo, before.tree, after.tree, changed, records);
	if (state().pending?.cwd === cwd) return;
	// Prune before publishing: past the size cap the store is switched off and these
	// very trees are dropped, and a card that cannot show or revert anything must not appear.
	// A shadow store serves one directory, whose only review is the one being replaced.
	const kept = await releaseSnapshots(after.repo, [before.tree, after.tree, ...runningTrees(after.repo)]).catch(() => true);
	if (state().pending?.cwd === cwd) return;
	// Only what this conversation changed makes a card; others' changes ride along for reference.
	const claimed = files.filter((file) => file.source !== "other");
	if (claimed.length === 0 || !kept) {
		publish(cwd, null);
	} else {
		publish(cwd, {
			cwd,
			repo: after.repo,
			before: before.tree,
			after: after.tree,
			files,
			additions: claimed.reduce((sum, f) => sum + f.additions, 0),
			deletions: claimed.reduce((sum, f) => sum + f.deletions, 0),
			reverted: new Set(),
			comments: [],
			note: "",
			unverified,
		});
	}
}

function ledgerKey(session: string, id: string): string {
	return `${session}\0${id}`;
}

function trimLedger(now: number): void {
	const ledger = state().ledger;
	for (const [key, entry] of ledger) {
		if (now - entry.record.startedAt > LEDGER_TTL_MS) ledger.delete(key);
	}
	// Map order is insertion order: the oldest calls go first.
	for (const key of ledger.keys()) {
		if (ledger.size <= LEDGER_MAX) break;
		ledger.delete(key);
	}
}

/**
 * From now on, judge each turn's files by the tool calls recorded through
 * {@link beginToolCall} / {@link endToolCall}. Called once the hooks that feed
 * them are registered; until then a turn's files are all its own.
 */
export function activateToolLedger(): void {
	state().ledgerActive = true;
}

export interface ToolCallInfo {
	id: string;
	session: string;
	cwd: string;
	tool: string;
}

/**
 * A tool call is about to run: snapshot the working tree first, so whatever it
 * changes can later be told apart from what changed around it. Held by the
 * host's `PreToolUse` hook, so the tool waits for the snapshot.
 */
export async function beginToolCall(call: ToolCallInfo): Promise<void> {
	const s = state();
	if (!s.ledgerActive || !writesFiles(call.tool)) return;
	const startedAt = Date.now();
	trimLedger(startedAt);
	const entry: LedgerEntry = { record: { id: call.id, session: call.session, startedAt, changes: null }, cwd: call.cwd, before: null };
	s.ledger.set(ledgerKey(call.session, call.id), entry);
	const before = await takeSnapshot(call.cwd);
	// Past the hook's budget the tool may have started without waiting for this snapshot.
	if (Date.now() - startedAt <= TOOL_SNAPSHOT_BUDGET_MS) entry.before = before;
}

/** The tool call finished (or failed): record what it changed. */
export async function endToolCall(call: Pick<ToolCallInfo, "id" | "session">): Promise<void> {
	const entry = state().ledger.get(ledgerKey(call.session, call.id));
	const before = entry?.before;
	if (!entry || !before) return;
	const after = await takeSnapshot(entry.cwd);
	if (!after || !sameRepo(before.repo, after.repo)) return;
	try {
		const changes = await pathChanges(after.repo, before.tree, after.tree);
		entry.record = { ...entry.record, changes };
	} catch {
		// Left without changes: the turn is reported as not fully verified.
	}
}

/** The shadow repository's location follows from its root, so kind and root identify a store. */
function sameRepo(a: SnapshotRepo, b: SnapshotRepo): boolean {
	return a.kind === b.kind && a.root === b.root;
}

/**
 * Feed conversation events in (wired once from `activate`). Resolves when the
 * work an event started is done, so tests can await it; production ignores it.
 */
export function handleConversationEvent(event: ConversationEvent): Promise<void> {
	const s = state();
	if (event.type === "conversation-changed") {
		const cwd = event.conversation.cwd;
		s.activeCwd = cwd;
		s.activeSession = event.conversation.id;
		// Prime the private index for this directory so the turn-start snapshot is
		// a stat sweep rather than a full hash of the repository.
		if (cwd && !s.lastKnown.has(cwd)) {
			const snap = takeSnapshot(cwd);
			s.lastKnown.set(cwd, snap);
			return snap.then(() => undefined);
		}
		return Promise.resolve();
	}
	if (event.type === "turn-start") {
		const cwd = s.activeCwd;
		if (!cwd) return Promise.resolve();
		// The card belongs under the turn that made the changes; a new turn hides it.
		publish(cwd, null);
		const before = takeSnapshot(cwd);
		s.pending = { cwd, before, startedAt: Date.now(), session: s.activeSession, calls: new Set() };
		return before.then(() => undefined);
	}
	if (event.type === "tool-call-start") {
		if (s.pending && writesFiles(event.toolName)) s.pending.calls.add(event.toolCallId);
		return Promise.resolve();
	}
	if (event.type === "turn-end") {
		const pending = s.pending;
		s.pending = null;
		const cwd = pending?.cwd ?? s.activeCwd;
		if (!cwd) return Promise.resolve();
		const before = pending?.before ?? s.lastKnown.get(cwd);
		if (!before) {
			// Never saw this directory before: this end becomes the next turn's baseline.
			s.lastKnown.set(cwd, takeSnapshot(cwd));
			return Promise.resolve();
		}
		// A turn whose start was missed has no time window to attribute changes in: all its files count as its own.
		return finishTurn(cwd, before, pending);
	}
	return Promise.resolve();
}

/** Outcome of putting files back (or forward): paths edited since, when it was refused. */
export type ApplyResult = { status: "done" } | { status: "conflict"; paths: string[] };

/**
 * Put the given turn files back to how they were before the turn (`direction:
 * "revert"`), or forward again to how the turn left them (`"restore"`).
 *
 * Files edited after the turn ended — by the user or by another turn — are
 * reported instead of overwritten, unless `force` says the user has seen them.
 */
export async function applyTurnFiles(
	cwd: string,
	paths: readonly string[],
	direction: "revert" | "restore",
	force = false,
): Promise<ApplyResult> {
	const review = getTurnReview(cwd);
	if (!review) return { status: "done" };
	const wanted = new Set(paths);
	// A large file the shadow snapshot left out has no recorded content to go back or forward to.
	// Changes made by someone else are only shown, never put back from here.
	const changes = review.files.filter(
		(file) =>
			wanted.has(file.path) &&
			!file.skipped &&
			file.source !== "other" &&
			review.reverted.has(file.path) === (direction === "restore"),
	);
	if (changes.length === 0) return { status: "done" };
	const touched = touchedPaths(changes);
	const [expected, target] = direction === "revert" ? [review.after, review.before] : [review.before, review.after];
	try {
		if (!force) {
			const edited = await pathsChangedSince(review.repo, expected, touched);
			if (edited.length > 0) return { status: "conflict", paths: edited };
		}
		await applyTreeToPaths(review.repo, target, touched);
	} catch (error) {
		// The snapshots behind this review were dropped with the store: nothing left to review.
		if (error instanceof ShadowRepoDisabled) publish(cwd, null);
		throw error;
	}
	update(cwd, (current) => {
		const reverted = new Set(current.reverted);
		for (const change of changes) {
			if (direction === "revert") reverted.add(change.path);
			else reverted.delete(change.path);
		}
		return { ...current, reverted };
	});
	emitRefreshSignal();
	return { status: "done" };
}

export function addReviewComment(cwd: string, comment: Omit<ReviewComment, "id">): void {
	const id = `c${state().nextCommentId++}`;
	update(cwd, (review) => ({ ...review, comments: [...review.comments, { ...comment, id }] }));
}

export function removeReviewComment(cwd: string, id: string): void {
	update(cwd, (review) => ({ ...review, comments: review.comments.filter((comment) => comment.id !== id) }));
}

export function setReviewNote(cwd: string, note: string): void {
	update(cwd, (review) => (review.note === note ? review : { ...review, note }));
}

/** Drop sent feedback; the changes themselves stay reviewable. */
export function clearReviewFeedback(cwd: string): void {
	update(cwd, (review) => ({ ...review, comments: [], note: "" }));
}

/**
 * Ask the Git panel to show the review view, optionally focused on one file.
 *
 * Opening the panel mounts it asynchronously, so the request is parked until a
 * panel for that cwd takes it ({@link takeReviewRequest}) — on mount or when
 * notified, whichever comes first.
 */
export function requestReview(cwd: string, path: string | null = null): void {
	const s = state();
	s.pendingRequest = { cwd, path };
	for (const listener of s.reviewRequests) listener();
}

/** Claim a parked request for `cwd`; `undefined` when there is none. */
export function takeReviewRequest(cwd: string | null | undefined): { path: string | null } | undefined {
	const s = state();
	if (!cwd || s.pendingRequest?.cwd !== cwd) return undefined;
	const { path } = s.pendingRequest;
	s.pendingRequest = null;
	return { path };
}

export function onReviewRequest(listener: () => void): () => void {
	const requests = state().reviewRequests;
	requests.add(listener);
	return () => requests.delete(listener);
}

/** Test hook: forget every review and tracking state. */
export function resetTurnReviews(): void {
	const s = state();
	s.reviews.clear();
	s.lastKnown.clear();
	s.pending = null;
	s.pendingRequest = null;
	s.activeCwd = null;
	s.activeSession = null;
	s.ledger.clear();
	s.ledgerActive = false;
	s.changedAt.clear();
	s.hydration = null;
	s.scope = "all";
	s.scopeLoaded = Promise.resolve();
	if (s.saveTimer !== null) clearTimeout(s.saveTimer);
	s.saveTimer = null;
	for (const listener of s.listeners) listener();
}
