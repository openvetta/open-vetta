import { atom, getDefaultStore } from "jotai";

export type ToastVariant = "info" | "success" | "warning" | "error";

export interface ToastAction {
	label: string;
	onClick: () => void;
}

export interface ToastItem {
	id: string;
	/** 见 {@link ShowToastInput.key}。 */
	key?: string;
	variant: ToastVariant;
	/** Optional bold title rendered above the message. */
	title?: string;
	message: string;
	/** Auto-dismiss delay in ms; 0 keeps it until manually dismissed. */
	durationMs: number;
	/** Optional single action button (e.g. "前往设置"). */
	action?: ToastAction;
}

/** Live toast stack, newest last. Rendered by the global {@link Toaster}. */
export const toastsAtom = atom<ToastItem[]>([]);

export interface ShowToastInput {
	/** 同 key 的提示还在屏幕上时原地更新，不再叠一条；用于会反复触发的同一个问题。 */
	key?: string;
	variant?: ToastVariant;
	title?: string;
	message: string;
	durationMs?: number;
	action?: ToastAction;
}

const DEFAULT_DURATION_MS = 4000;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Imperatively push a toast onto the global stack. Usable from anywhere
 * (event handlers, plugin gating, IPC callbacks) without a React context.
 * Returns the toast id so callers can dismiss it early.
 */
export function showToast(input: ShowToastInput): string {
	const store = getDefaultStore();
	const shown = input.key === undefined ? undefined : store.get(toastsAtom).find((toast) => toast.key === input.key);
	const id = shown?.id ?? crypto.randomUUID();
	clearTimer(id);
	const durationMs = input.durationMs ?? DEFAULT_DURATION_MS;
	const item: ToastItem = {
		id,
		key: input.key,
		variant: input.variant ?? "info",
		title: input.title,
		message: input.message,
		durationMs,
		action: input.action,
	};
	store.set(toastsAtom, (prev) => (shown ? prev.map((toast) => (toast.id === id ? item : toast)) : [...prev, item]));
	if (durationMs > 0) {
		timers.set(
			id,
			setTimeout(() => dismissToast(id), durationMs),
		);
	}
	return id;
}

function clearTimer(id: string): void {
	const timer = timers.get(id);
	if (!timer) return;
	clearTimeout(timer);
	timers.delete(id);
}

/** 提示还在屏幕上，没被用户关掉也没到时间。 */
export function isToastVisible(id: string): boolean {
	return getDefaultStore()
		.get(toastsAtom)
		.some((toast) => toast.id === id);
}

export function dismissToast(id: string): void {
	clearTimer(id);
	getDefaultStore().set(toastsAtom, (prev) => prev.filter((toast) => toast.id !== id));
}
