import type { AssistantMessage, AssistantMessageEventStream } from "@vetta/ai";

/**
 * A summary stream may stay quiet this long before it counts as stuck. Slow output is fine: only
 * silence ends the request, so a slow model still finishes a long summary.
 */
export const DEFAULT_SUMMARY_STALL_TIMEOUT_MS = 300_000;

/** The provider went silent mid-summary. Classified as transient so the summary is retried. */
export class CompactionSummaryStallError extends Error {
	constructor(readonly stallTimeoutMs: number) {
		super(`Compaction summary produced no output for ${formatSeconds(stallTimeoutMs)} (ETIMEDOUT)`);
		this.name = "CompactionSummaryStallError";
	}
}

/** Reads a summary stream to its result, giving up once it produces nothing for `stallTimeoutMs`. */
export async function completeSummaryStream(
	open: (signal: AbortSignal) => AssistantMessageEventStream | Promise<AssistantMessageEventStream>,
	stallTimeoutMs: number,
	signal?: AbortSignal,
): Promise<AssistantMessage> {
	const controller = new AbortController();
	const forwardAbort = () => controller.abort(signal?.reason);
	if (signal?.aborted) forwardAbort();
	else signal?.addEventListener("abort", forwardAbort, { once: true });
	let timer: ReturnType<typeof setTimeout> | undefined;
	let rejectStall: (error: CompactionSummaryStallError) => void = () => undefined;
	const stalled = new Promise<never>((_resolve, reject) => {
		rejectStall = reject;
	});
	const armStallTimer = () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			const error = new CompactionSummaryStallError(stallTimeoutMs);
			controller.abort(error);
			rejectStall(error);
		}, stallTimeoutMs);
	};
	const read = async () => {
		const stream = await open(controller.signal);
		for await (const _event of stream) armStallTimer();
		return await stream.result();
	};
	try {
		armStallTimer();
		return await Promise.race([read(), stalled]);
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", forwardAbort);
	}
}

function formatSeconds(ms: number): string {
	return ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`;
}
