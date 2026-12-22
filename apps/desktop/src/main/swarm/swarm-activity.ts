import type { CodingAgentSwarmActivity } from "@vetta/coding-agent/composition";
import type { RuntimeHost } from "@vetta/runtime-core";

type SessionPaths = Pick<RuntimeHost, "getSessionPath">;

/**
 * Sessions whose swarm workers are at work. Workers run outside the RuntimeHost, so while the
 * coordinator rests its session does not count as running, although closing it would stop them.
 */
export class SwarmActivityRegistry {
	private readonly working = new Set<string>();
	private readonly listeners = new Set<() => void>();

	report({ coordinatorSessionId, working }: CodingAgentSwarmActivity): void {
		if (this.working.has(coordinatorSessionId) === working) return;
		if (working) this.working.add(coordinatorSessionId);
		else this.working.delete(coordinatorSessionId);
		for (const listener of this.listeners) listener();
	}

	hasWorking(): boolean {
		return this.working.size > 0;
	}

	workingPaths(runtime: SessionPaths): string[] {
		return [...this.working].flatMap((sessionId) => runtime.getSessionPath(sessionId) ?? []);
	}

	onChanged(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
}

const registry = new SwarmActivityRegistry();

export function getDesktopSwarmActivity(): SwarmActivityRegistry {
	return registry;
}

/** Sessions that must not be closed, moved or cleaned up: a turn is running, or their workers are at work. */
export function getBusySessionPaths(
	runtime: SessionPaths & Pick<RuntimeHost, "getRunningSessionPaths">,
	activity: SwarmActivityRegistry = registry,
): string[] {
	return [...new Set([...runtime.getRunningSessionPaths(), ...activity.workingPaths(runtime)])];
}
