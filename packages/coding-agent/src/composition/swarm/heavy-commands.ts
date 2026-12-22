import { availableParallelism } from "node:os";

const SCRIPT = "(?:test|build|check|typecheck|type-check|lint|verify|ci|install)(?::[\\w:.-]+)?";
const HEAVY_CALLS: readonly RegExp[] = [
	new RegExp(`^(?:npm|pnpm|yarn|bun)\\s+(?:(?:run|-\\S+)\\s+)*${SCRIPT}(?:\\s|$)`),
	new RegExp(`^(?:turbo|nx)\\s+(?:run\\s+)?${SCRIPT}(?:\\s|$)`),
	/^(?:vitest|jest|mocha|tsc|tsgo|webpack|rollup|pytest|tox|rspec|phpunit|ctest|ninja|make|xcodebuild|mvn|gradle|gradlew)(?:\s|$)/,
	/^(?:vite|next|nuxt|astro|docker|podman|bazel)\s+build(?:\s|$)/,
	/^playwright\s+test(?:\s|$)/,
	/^cargo\s+(?:build|test|check|clippy|bench)(?:\s|$)/,
	/^(?:go|swift|dotnet)\s+(?:build|test|vet)(?:\s|$)/,
	/^cmake\s+--build(?:\s|$)/,
	/^python[\d.]*\s+-m\s+(?:pytest|unittest)(?:\s|$)/,
];
const NEVER_ENDS_OR_TRIVIAL = /\s--(?:watch|help|version)(?:[\s=]|$)/;
/** What may stand before the program itself: variables, wrappers, a path. */
const PREFIX = /^(?:\w+=\S*\s+|(?:time|nice|env|npx|bunx|(?:pnpm|yarn|bundle)\s+exec|uv\s+run|poetry\s+run)\s+)+/;

/** Whether `command` runs a build or a test suite, the kind that keeps every core busy. A guess from its words. */
export function isHeavyCommand(command: string): boolean {
	return command.split(/[;&|\n()]+/).some((part) => {
		const call = part
			.trim()
			.replace(PREFIX, "")
			.replace(/^\S*\//, "");
		return !NEVER_ENDS_OR_TRIVIAL.test(call) && HEAVY_CALLS.some((pattern) => pattern.test(call));
	});
}

/** A command that hangs, or waits for the user's approval, must not hold everyone else up for good. */
const LONGEST_WAIT_MS = 10 * 60_000;

/**
 * core-model.md「共享资源」: builds and test suites take turns, a few at once, so five workers testing
 * together do not make the whole computer slow. First come, first served.
 */
export class HeavyCommandSlots {
	private running = 0;
	private readonly waiting: Array<() => void> = [];

	constructor(
		private readonly limit: number,
		private readonly longestWaitMs = LONGEST_WAIT_MS,
	) {}

	/** Resolves with the function that gives the slot back. Rejects, holding nothing, once `signal` aborts. */
	async acquire(signal: AbortSignal, onWait?: () => void): Promise<() => void> {
		signal.throwIfAborted();
		if (this.running >= this.limit) {
			onWait?.();
			await new Promise<void>((resolve, reject) => {
				const leave = () => {
					clearTimeout(timer);
					signal.removeEventListener("abort", onAbort);
					const at = this.waiting.indexOf(start);
					if (at !== -1) this.waiting.splice(at, 1);
				};
				const start = () => {
					leave();
					this.running++;
					resolve();
				};
				const onAbort = () => {
					leave();
					reject(signal.reason);
				};
				const timer = setTimeout(start, this.longestWaitMs);
				signal.addEventListener("abort", onAbort, { once: true });
				this.waiting.push(start);
			});
		} else {
			this.running++;
		}
		let held = true;
		return () => {
			if (!held) return;
			held = false;
			this.running--;
			if (this.running < this.limit) this.waiting[0]?.();
		};
	}
}

/** Every swarm in this process shares the computer, so they share the slots. */
export const sharedHeavyCommandSlots = new HeavyCommandSlots(
	Math.min(4, Math.max(2, Math.floor(availableParallelism() / 4))),
);
