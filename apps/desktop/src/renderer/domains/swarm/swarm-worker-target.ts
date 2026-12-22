import { useNavigate } from "@tanstack/react-router";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import { memberDisplayName } from "@vetta-org/theme-ui/swarm";
import { useCallback } from "react";

/**
 * Opens a worker's own session, read-only, from every entry: board, overview, hive and reply cards. A worker
 * that has not started yet has no session to open.
 */
export function useOpenSwarmWorker(view: CodingAgentSwarmView | null | undefined): (worker: string) => void {
	const navigate = useNavigate();
	const members = view?.members;
	return useCallback(
		(worker) => {
			const member = members?.find((candidate) => candidate.name === worker);
			if (!member?.sessionFile) return;
			void navigate({
				to: "/viewer/$path",
				params: { path: encodeURIComponent(member.sessionFile) },
				search: { origin: "subagent", title: memberDisplayName(member.name) },
			});
		},
		[members, navigate],
	);
}
