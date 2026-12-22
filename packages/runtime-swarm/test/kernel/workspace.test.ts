import { describe, expect, it } from "vitest";
import {
	foldSwarmEvents,
	recordMemberProgress,
	retireWorker,
	type SpawnWorkerInput,
	spawnWorkers,
	swarmId,
} from "../../src/index.js";
import { generalWorker, Harness, memberName, readonlyWorker } from "./harness.js";

const owner = (name: string, ...paths: string[]): SpawnWorkerInput => ({
	name,
	kind: "general",
	brief: `write ${name}`,
	workingCopy: { kind: "claims", reason: "shared-workspace", paths },
});

function spawn(h: Harness, workspace: "copy" | "shared" | undefined, ...workers: SpawnWorkerInput[]) {
	return spawnWorkers(
		h.state,
		{ requestedBy: "coordinator", swarmId: swarmId("s1"), ...(workspace ? { workspace } : {}), workers },
		h.ctx,
	);
}

describe("the swarm's workspace", () => {
	it("defaults to copies, where paths mean nothing", () => {
		const h = new Harness();
		expect(spawn(h, undefined, owner("home", "home.tsx"))).toMatchObject({
			error: { kind: "paths-not-applicable", name: "home" },
		});
		h.ok(spawn(h, undefined, generalWorker("api")));
		expect(h.state.swarm?.workspace).toBe("copy");
	});

	it("when shared, needs paths from every worker that writes and from no other", () => {
		const h = new Harness();
		expect(spawn(h, "shared", owner("home"))).toMatchObject({ error: { kind: "paths-required", name: "home" } });
		h.ok(spawn(h, "shared", owner("home", "home.tsx"), readonlyWorker("research")));
		expect(h.state.swarm?.workspace).toBe("shared");
		expect(h.member("home").workingCopy).toMatchObject({ kind: "claims", paths: ["home.tsx"] });
	});

	it("stays what the first spawn made it until the swarm ends", () => {
		const h = new Harness();
		h.ok(spawn(h, "shared", owner("home", "home.tsx")));
		expect(spawn(h, "copy", generalWorker("api"))).toMatchObject({
			error: { kind: "workspace-fixed", workspace: "shared" },
		});
		expect(spawn(h, undefined, generalWorker("api"))).toMatchObject({ error: { kind: "paths-required" } });
		h.ok(spawn(h, undefined, owner("login", "login.tsx")));
	});

	it("records the paths claimed later, and drops them when the worker retires", () => {
		const h = new Harness();
		const home = memberName("home");
		h.ok(spawn(h, "shared", owner("home", "home.tsx"), owner("login", "login.tsx")));
		h.apply(recordMemberProgress(h.state, { member: home, claimedPaths: ["home.tsx", "hero.tsx"] }, h.ctx));
		expect(foldSwarmEvents(h.log).members.get(home)?.workingCopy).toMatchObject({ paths: ["home.tsx", "hero.tsx"] });
		h.end("home", "done");
		h.ok(retireWorker(h.state, { member: home, disposition: { kind: "clean" } }, h.ctx));
		expect(h.member("home").workingCopy).toMatchObject({ paths: [] });
	});
});
