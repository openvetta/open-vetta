import type {
	CodingAgentSwarmHostPort,
	CodingAgentSwarmWorkingCopyPort,
	CodingAgentSwarmWorkspace,
} from "@vetta/coding-agent/composition";
import type { OpenResult, WorkingCopyPort } from "@vetta/runtime-node/working-copy";
import type { BrowserSessionRegistry } from "../browser-automation/browser-session-registry.js";

export interface DesktopSwarmHostPortOptions {
	readonly workingCopies: WorkingCopyPort;
	readonly reportWorkerSession: CodingAgentSwarmHostPort["reportWorkerSession"];
	readonly reportActivity: NonNullable<CodingAgentSwarmHostPort["reportActivity"]>;
	/** Read per call: the browser service is created lazily and can be replaced after shutdown. */
	readonly browserProfileLeases: () => Pick<
		BrowserSessionRegistry,
		"acquirePersistentProfileLease" | "listPersistentProfileLeaseWaiters"
	>;
}

/** The desktop's resources for swarm workers: working copies, the usage monitor and browser profiles. */
export function createDesktopSwarmHostPort(options: DesktopSwarmHostPortOptions): CodingAgentSwarmHostPort {
	return {
		workingCopies: createSwarmWorkingCopyPort(options.workingCopies),
		reportWorkerSession: options.reportWorkerSession,
		reportActivity: options.reportActivity,
		acquireBrowserProfileLease: (request) => options.browserProfileLeases().acquirePersistentProfileLease(request),
		listBrowserProfileWaits: () => options.browserProfileLeases().listPersistentProfileLeaseWaiters(),
	};
}

/**
 * Worker ids name the copies. The service shares its store with isolated subagents (ADR-0181);
 * both use generated ids, so they do not collide.
 */
export function createSwarmWorkingCopyPort(copies: WorkingCopyPort): CodingAgentSwarmWorkingCopyPort {
	return {
		open: async ({ workerId, coordinatorCwd }) =>
			toWorkspace(await copies.open({ id: workerId, dir: coordinatorCwd }), workerId),
		sync: (workerId) => copies.sync(workerId),
		land: (workerId) => copies.land(workerId),
		undo: (workerId, landingId, undoOptions) => copies.undo(workerId, landingId, undoOptions),
		measure: (workerId) => copies.measure(workerId),
		discard: async (workerId) => {
			await copies.discard(workerId);
		},
		restore: async (workerId) => {
			const copy = await copies.restore(workerId);
			return { kind: "copy", copyKind: copy.kind, cwd: copy.cwd };
		},
		forget: (workerId) => copies.forget(workerId),
	};
}

function toWorkspace(opened: OpenResult, workerId: string): CodingAgentSwarmWorkspace {
	if (opened.kind === "use-claims") return { kind: "claims", reason: opened.reason };
	// A discarded copy keeps its id until it is restored or forgotten; opening it again would hand
	// the worker a directory that no longer exists.
	if (opened.copy.status !== "open") throw new Error(`The working copy of swarm worker "${workerId}" was discarded`);
	return { kind: "copy", copyKind: opened.copy.kind, cwd: opened.copy.cwd };
}
