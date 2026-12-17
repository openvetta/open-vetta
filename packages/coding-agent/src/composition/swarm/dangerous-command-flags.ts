import type { SessionExecutionMode } from "@vetta/runtime-core";
import type { CodingAgentToolInterceptor } from "../../interception/tool/contracts.js";

/** The command tools; both take the command line as `command`. */
export const SWARM_COMMAND_TOOL_NAMES: ReadonlySet<string> = new Set(["bash", "shell"]);

/**
 * The first of `flags` the command passes as a whole argument: `--flag` or `--flag=value`, quoted
 * or not, in any segment of the line. Text that merely contains a flag (`--flag-like`, a path,
 * a longer word) does not count. The list is the user's setting; the core knows no flag itself.
 */
export function findDangerousFlag(command: string, flags: readonly string[]): string | undefined {
	const wanted = flags.map((flag) => flag.trim()).filter((flag) => flag.length > 0);
	if (wanted.length === 0) return undefined;
	for (const word of commandWords(command)) {
		const flag = wanted.find((candidate) => word === candidate || word.startsWith(`${candidate}=`));
		if (flag) return flag;
	}
	return undefined;
}

/**
 * Refuses, in full-access mode only, a command that passes a flag from the user's list: such flags
 * tell an external tool to skip its own permission checks, and without the OS sandbox nothing else
 * holds it back. In sandbox mode the OS contains the command, so nothing is checked.
 */
export function createDangerousCommandFlagInterceptor(options: {
	readonly flags: readonly string[];
	readonly readExecutionMode: () => SessionExecutionMode | undefined;
}): CodingAgentToolInterceptor {
	return {
		async before({ tool, input }) {
			if (!SWARM_COMMAND_TOOL_NAMES.has(tool.name) || options.readExecutionMode() !== "full-access")
				return undefined;
			const flag = findDangerousFlag(typeof input.command === "string" ? input.command : "", options.flags);
			if (!flag) return undefined;
			return {
				block: {
					reason:
						`This command passes ${flag}, which the user listed as a flag that skips a tool's own permission checks. ` +
						"In full-access mode nothing else would contain it, so it was refused. Do not retry it or work around it: " +
						"tell whoever asked that the user can switch this conversation to sandbox mode, where the OS contains such commands.",
				},
			};
		},
	};
}

/** The words of a shell command line as the program would receive them: quotes removed, split at blanks and operators. */
function commandWords(source: string): string[] {
	const words: string[] = [];
	let word = "";
	let hasWord = false;
	let quote: "'" | '"' | undefined;
	const end = () => {
		if (hasWord) words.push(word);
		word = "";
		hasWord = false;
	};
	for (let index = 0; index < source.length; index += 1) {
		const char = source[index] as string;
		if (quote) {
			if (char === quote) quote = undefined;
			else if (quote === '"' && char === "\\" && index + 1 < source.length) {
				index += 1;
				word += source[index];
			} else word += char;
			continue;
		}
		if (char === "'" || char === '"') {
			quote = char;
			hasWord = true;
		} else if (char === "\\" && index + 1 < source.length) {
			index += 1;
			word += source[index];
			hasWord = true;
		} else if (/\s/.test(char) || ";|&()<>`".includes(char)) {
			end();
		} else {
			word += char;
			hasWord = true;
		}
	}
	end();
	return words;
}
