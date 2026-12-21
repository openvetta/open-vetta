import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";

/**
 * A verifier runs tests where the change lives: a command that starts with `cd <a worker's copy> &&`
 * runs in that copy and may do anything there; anywhere else only read-only commands run. In sandbox
 * mode the command may write only that copy.
 */

/** A worker's working copy a verifier may run commands in. */
export interface VerifiableCopy {
	readonly worker: string;
	readonly cwd: string;
}

const CD = String.raw`[ \t]*cd[ \t]+(?:"([^"]+)"|'([^']+)'|([^\s;&|"'\`$()<>]+))[ \t]*&&`;
/** The command as the model wrote it: the `cd` must open it. */
const LEADING_CD = new RegExp(`^${CD}`);
/** The command as the shell receives it, after the shell's own prefix lines. */
const LEADING_CD_AFTER_PREFIX = new RegExp(`^${CD}`, "m");

/**
 * The copy a command runs in, read from its leading `cd <dir> &&`. With `afterPrefix`, the command
 * is the one the shell receives, which may open with the shell's prefix lines.
 */
export function copyOfCommand(
	command: string,
	cwd: string,
	copies: readonly VerifiableCopy[],
	options: { readonly afterPrefix?: boolean } = {},
): VerifiableCopy | undefined {
	const match = (options.afterPrefix ? LEADING_CD_AFTER_PREFIX : LEADING_CD).exec(command);
	const target = match?.[1] ?? match?.[2] ?? match?.[3];
	if (!target) return undefined;
	const directory = canonical(resolve(cwd, target));
	return copies.find((copy) => contains(canonical(copy.cwd), directory));
}

/** Where a verifier's command is turned away, it learns where it could run it instead. */
export function verifierCommandHint(copies: readonly VerifiableCopy[]): string {
	if (copies.length === 0) return "No worker has a working copy to run tests in yet.";
	return [
		"To run tests or other checks, run them inside the working copy of the worker you check, starting the command with `cd <copy> &&`:",
		...copies.map((copy) => `- @${copy.worker}: ${copy.cwd}`),
	].join("\n");
}

function contains(root: string, path: string): boolean {
	const inner = relative(root, path);
	return inner === "" || (!inner.startsWith("..") && !isAbsolute(inner));
}

/** macOS reaches temp directories through `/var` and `/private/var`; compare real paths where they exist. */
function canonical(path: string): string {
	try {
		return realpathSync.native(path);
	} catch {
		return path;
	}
}
