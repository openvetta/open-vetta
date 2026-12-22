import { describe, expect, it } from "vitest";
import {
	collectRunningInteractiveSessionIds,
	IDLE_RESIDENT_SESSION_LIMIT,
	InteractiveSessionResidencyTracker,
} from "../conversations/idle-session-residency.js";
import { getBusySessionPaths, SwarmActivityRegistry } from "./swarm-activity.js";

const runtime = {
	getSessionPath: (id: string) => (id === "unknown" ? undefined : `/s/${id}.jsonl`),
	getRunningSessionPaths: () => ["/s/running.jsonl"],
};

describe("SwarmActivityRegistry", () => {
	it("tells listeners only about changes, and skips sessions without a file", () => {
		const activity = new SwarmActivityRegistry();
		const seen: string[][] = [];
		activity.onChanged(() => seen.push(activity.workingPaths(runtime)));
		activity.report({ coordinatorSessionId: "queen", working: true });
		activity.report({ coordinatorSessionId: "queen", working: true });
		activity.report({ coordinatorSessionId: "unknown", working: true });
		activity.report({ coordinatorSessionId: "queen", working: false });
		expect(seen).toEqual([["/s/queen.jsonl"], ["/s/queen.jsonl"], []]);
	});

	it("keeps a resting coordinator's session open while its workers work, and lets it go afterwards", () => {
		const activity = new SwarmActivityRegistry();
		const tracker = new InteractiveSessionResidencyTracker();
		const ids = ["queen", ...Array.from({ length: IDLE_RESIDENT_SESSION_LIMIT }, (_, index) => `later-${index}`)];
		for (const id of ids) tracker.touch(id);
		const evicted = () =>
			tracker.idsToEvict(
				collectRunningInteractiveSessionIds(ids, runtime.getSessionPath, getBusySessionPaths(runtime, activity)),
			);
		activity.report({ coordinatorSessionId: "queen", working: true });
		expect(evicted()).toEqual([]);
		activity.report({ coordinatorSessionId: "queen", working: false });
		expect(evicted()).toEqual(["queen"]);
	});
});
