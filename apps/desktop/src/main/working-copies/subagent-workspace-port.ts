import type { CodingAgentRuntimeCompositionOptions } from "@vetta/coding-agent/composition";
import type { WorkingCopyPort } from "@vetta/runtime-node/working-copy";

type SubagentWorkspacePort = NonNullable<CodingAgentRuntimeCompositionOptions["subagentWorkspacePort"]>;

/**
 * Gives subagent types that declare an isolated workspace their own working copy
 * (ADR-0181). The copy outlives the child session: releasing the lease keeps it, so
 * a resumed child finds its work again, and only landing or discarding ends it.
 */
export function createSubagentWorkspacePort(copies: Pick<WorkingCopyPort, "open">): SubagentWorkspacePort {
	return {
		async acquire({ parentCwd, childId, taskName, policy }) {
			if (policy.mode === "shared") return { cwd: parentCwd, mode: "shared", release: () => {} };
			const opened = await copies.open({ id: childId, dir: parentCwd });
			if (opened.kind === "copy") {
				if (opened.copy.status !== "open") {
					throw new Error(`The working copy of subagent "${taskName}" was discarded`);
				}
				return { cwd: opened.copy.cwd, mode: "isolated", release: () => {} };
			}
			if (policy.fallback === "error") {
				throw new Error(
					`Subagent "${taskName}" needs a working copy of ${parentCwd}, but none can be made (${opened.reason})`,
				);
			}
			return { cwd: parentCwd, mode: "shared", release: () => {} };
		},
	};
}
