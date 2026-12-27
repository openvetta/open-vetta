import { disposeHighlighter } from "@pierre/diffs";

export const DEFAULT_DIFF_HIGHLIGHTER_IDLE_DISPOSE_MS = 60_000;

export interface DiffHighlighterLifecycleOptions {
	readonly idleDisposeMs?: number;
	readonly dispose?: () => Promise<void> | void;
}

/**
 * Tracks active `@pierre/diffs` views and disposes its module-level Shiki highlighter
 * after an idle period with no mounted diff panes, matching the host Shiki lifecycle.
 */
export class DiffHighlighterLifecycle {
	private activeCount = 0;
	private idleTimer: ReturnType<typeof setTimeout> | null = null;
	private readonly idleDisposeMs: number;
	private readonly disposeFn: () => Promise<void> | void;

	constructor(options: DiffHighlighterLifecycleOptions = {}) {
		this.idleDisposeMs = options.idleDisposeMs ?? DEFAULT_DIFF_HIGHLIGHTER_IDLE_DISPOSE_MS;
		this.disposeFn = options.dispose ?? (() => disposeHighlighter());
	}

	acquire(): () => void {
		this.activeCount += 1;
		this.clearTimer();
		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.activeCount = Math.max(0, this.activeCount - 1);
			if (this.activeCount === 0) this.scheduleDispose();
		};
	}

	disposeNow(): void {
		this.clearTimer();
		if (this.activeCount > 0) return;
		try {
			void Promise.resolve(this.disposeFn()).catch(() => undefined);
		} catch {
			// Best-effort cleanup; the next diff mount recreates the highlighter lazily.
		}
	}

	private clearTimer(): void {
		if (this.idleTimer !== null) {
			clearTimeout(this.idleTimer);
			this.idleTimer = null;
		}
	}

	private scheduleDispose(): void {
		this.clearTimer();
		if (this.idleDisposeMs <= 0) return;
		this.idleTimer = setTimeout(() => {
			this.idleTimer = null;
			this.disposeNow();
		}, this.idleDisposeMs);
		(this.idleTimer as unknown as { unref?: () => void }).unref?.();
	}
}

const sharedDiffHighlighterLifecycle = new DiffHighlighterLifecycle();

export function acquireDiffHighlighter(): () => void {
	return sharedDiffHighlighterLifecycle.acquire();
}
