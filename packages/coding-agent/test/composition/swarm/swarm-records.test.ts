import type { ConversationDocument } from "@vetta/runtime-core";
import {
	DEFAULT_SWARM_LIMITS,
	EMPTY_SWARM_STATE,
	foldSwarmEvents,
	routePost,
	type SwarmEvent,
	spawnWorkers,
	swarmId,
} from "@vetta/runtime-swarm";
import { describe, expect, it } from "vitest";
import { parseSwarmRecord, SwarmRecordLog } from "../../../src/composition/swarm/swarm-records.js";

const ctx = { now: 1_000, limits: DEFAULT_SWARM_LIMITS };

function kernelEvents(): SwarmEvent[] {
	const spawned = spawnWorkers(
		EMPTY_SWARM_STATE,
		{
			requestedBy: "coordinator",
			swarmId: swarmId("s1"),
			workers: [
				{
					name: "alpha",
					kind: "general",
					brief: "Do it.",
					workingCopy: { kind: "claims", reason: "no-cheap-clone", paths: [] },
				},
				{ name: "beta", kind: "verifier", brief: "Check it." },
			],
		},
		ctx,
	);
	if (!spawned.ok) throw new Error("spawn failed");
	const posted = routePost(spawned.state, { author: "coordinator", to: ["all"], intent: "inform", text: "hi" }, ctx);
	if (!posted.ok) throw new Error("post failed");
	return [...spawned.events, ...posted.events];
}

function documentOf(entries: readonly { customType: string; data: unknown }[]): ConversationDocument {
	return {
		entries: entries.map(({ customType, data }, index) => ({
			type: "custom",
			id: `e${index}`,
			parentId: null,
			timestamp: new Date(0).toISOString(),
			customType,
			data,
		})),
	} as unknown as ConversationDocument;
}

describe("swarm records", () => {
	it("reads back every record the kernel writes, rebuilding the same state", () => {
		const events = kernelEvents();
		const issues: string[] = [];
		const log = new SwarmRecordLog({ createEntryId: () => "x", onIssue: (message) => issues.push(message) });
		const read = log.read(documentOf(events.map((event) => ({ customType: event.type, data: event }))));
		expect(issues).toEqual([]);
		expect(foldSwarmEvents(read)).toEqual(foldSwarmEvents(events));
	});

	it("reads records written before goals, tasks and todo items were kept", () => {
		const events = kernelEvents();
		const issues: string[] = [];
		const log = new SwarmRecordLog({ createEntryId: () => "x", onIssue: (message) => issues.push(message) });
		const old = events.map((event) => {
			const data = structuredClone(event) as unknown as Record<string, Record<string, unknown> | undefined>;
			delete data.swarm?.goal;
			delete data.swarm?.tasks;
			delete data.member?.todos;
			return { customType: event.type, data };
		});
		const state = foldSwarmEvents(log.read(documentOf(old)));
		expect(issues).toEqual([]);
		expect(state.swarm).toMatchObject({ goal: null, tasks: [] });
		expect([...state.members.values()].map(({ todos }) => todos)).toEqual([[], []]);
	});

	it("reads a swarm that paused at the removed spending limit as one the user stopped", () => {
		const [opened] = kernelEvents();
		if (opened?.type !== "swarm_state_v1") throw new Error("expected the swarm's own record first");
		const swarm = { ...opened.swarm, costPausedAt: 2.1, phase: { kind: "paused", reason: "cost-limit", at: 9 } };
		const parsed = parseSwarmRecord("swarm_state_v1", { ...opened, swarm });
		expect(parsed).toMatchObject({ ok: true, event: { swarm: { phase: { kind: "paused", reason: "user-stop" } } } });
	});

	it("skips and reports a malformed record instead of folding it", () => {
		const [first, ...rest] = kernelEvents();
		const broken = { ...first, swarm: { phase: "running" } };
		const issues: string[] = [];
		const log = new SwarmRecordLog({ createEntryId: () => "x", onIssue: (message) => issues.push(message) });
		const read = log.read(
			documentOf([
				{ customType: "swarm_state_v1", data: broken },
				{ customType: "swarm_member_v1", data: rest[0] && { ...rest[0], type: "swarm_post_v1" } },
				{ customType: "other_extension_v1", data: { anything: true } },
			]),
		);
		expect(read).toEqual([]);
		expect(issues).toHaveLength(2);
		expect(parseSwarmRecord("swarm_state_v1", null).ok).toBe(false);
	});
});
