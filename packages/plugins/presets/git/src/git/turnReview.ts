import type { ConversationEvent } from "@vetta-org/plugin-sdk";
import { emitRefreshSignal, turnReviewSlot } from "./runtime";
import type { TurnReviewScope } from "./settings";
import { loadSettings, onSettingsChanged } from "./settings";
import { forgetShadowRepo, ShadowRepoDisabled, resolveSnapshotRepo, type SnapshotRepo } from "./snapshotRepo";
import type { TurnFileChange } from "./turnSnapshot";
import {
	applyTreeToPaths,
	diffSnapshots,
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
}

interface Snapshot {
	repo: SnapshotRepo;
	tree: string;
}

interface PendingTurn {
	cwd: string;
	before: Promise<Snapshot | null>;
}

interface ReviewState {
	reviews: Map<string, TurnReview>;
	listeners: Set<() => void>;
	activeCwd: string | null;
	pending: PendingTurn | null;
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
		pending: null,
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

async function finishTurn(cwd: string, beforePromise: Promise<Snapshot | null>): Promise<void> {
	const afterPromise = takeSnapshot(cwd);
	state().lastKnown.set(cwd, afterPromise);
	const [before, after] = await Promise.all([beforePromise, afterPromise]);
	// A newer turn has started meanwhile; its own end will publish.
	if (state().pending?.cwd === cwd) return;
	if (!before || !after || !sameRepo(before.repo, after.repo)) {
		publish(cwd, null);
		return;
	}
	let files: TurnFileChange[];
	try {
		files = await diffSnapshots(after.repo, before.tree, after.tree);
	} catch {
		files = [];
	}
	if (state().pending?.cwd === cwd) return;
	// Prune before publishing: past the size cap the store is switched off and these
	// very trees are dropped, and a card that cannot show or revert anything must not appear.
	// A shadow store serves one directory, whose only review is the one being replaced.
	const kept = await releaseSnapshots(after.repo, [before.tree, after.tree]).catch(() => true);
	if (state().pending?.cwd === cwd) return;
	if (files.length === 0 || !kept) {
		publish(cwd, null);
	} else {
		publish(cwd, {
			cwd,
			repo: after.repo,
			before: before.tree,
			after: after.tree,
			files,
			additions: files.reduce((sum, f) => sum + f.additions, 0),
			deletions: files.reduce((sum, f) => sum + f.deletions, 0),
			reverted: new Set(),
			comments: [],
			note: "",
		});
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
		s.pending = { cwd, before };
		return before.then(() => undefined);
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
		return finishTurn(cwd, before);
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
	const changes = review.files.filter(
		(file) => wanted.has(file.path) && !file.skipped && review.reverted.has(file.path) === (direction === "restore"),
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
	s.changedAt.clear();
	s.hydration = null;
	s.scope = "all";
	s.scopeLoaded = Promise.resolve();
	if (s.saveTimer !== null) clearTimeout(s.saveTimer);
	s.saveTimer = null;
	for (const listener of s.listeners) listener();
}
