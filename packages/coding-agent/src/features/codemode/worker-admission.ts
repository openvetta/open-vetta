/** A reserved worker slot. `release` is idempotent. */
export interface WorkerSlot {
	release(): void;
}

/**
 * Caps how many sandbox workers are alive at once. Waiters are served first in, first out,
 * and a waiter leaves the queue when its signal aborts.
 */
export class WorkerAdmission {
	private available: number;
	private readonly waiters: Array<(slot: WorkerSlot) => void> = [];

	constructor(limit: number) {
		this.available = limit;
	}

	reserve(signal?: AbortSignal): Promise<WorkerSlot> {
		if (signal?.aborted) return Promise.reject(signal.reason);
		if (this.available > 0) {
			this.available -= 1;
			return Promise.resolve(this.createSlot());
		}
		return new Promise((resolve, reject) => {
			const waiter = (slot: WorkerSlot) => {
				signal?.removeEventListener("abort", onAbort);
				resolve(slot);
			};
			const onAbort = () => {
				const index = this.waiters.indexOf(waiter);
				if (index >= 0) this.waiters.splice(index, 1);
				reject(signal?.reason);
			};
			this.waiters.push(waiter);
			signal?.addEventListener("abort", onAbort, { once: true });
		});
	}

	private createSlot(): WorkerSlot {
		let released = false;
		return {
			release: () => {
				if (released) return;
				released = true;
				const next = this.waiters.shift();
				if (next) next(this.createSlot());
				else this.available += 1;
			},
		};
	}
}

/** Shared by every session in the process. */
export const CODEMODE_WORKER_ADMISSION = new WorkerAdmission(2);
