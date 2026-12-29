import { describe, expect, it } from "vitest";
import { swarmMember, swarmView } from "./swarm-fixtures.test-support";
import { endedSwarmRecords, placeSwarmRecords } from "./swarm-records";

const user = (id: string, timestamp: number) => ({ id, kind: "user", timestamp });
const agent = (id: string, timestamp: number) => ({ id, kind: "agent", timestamp });
const HISTORY = [user("u1", 10), agent("a1", 11), agent("wake", 30), user("u2", 50), agent("a2", 51)];
const place = (endedAt: number, items = HISTORY) => placeSwarmRecords(items, [{ swarmId: "s", endedAt }]).get("s");

describe("placeSwarmRecords", () => {
	it("keeps a swarm under the turn that finished it, whatever is said later", () => {
		expect(place(35)).toBe("wake");
		expect(place(35, [...HISTORY, user("u3", 60), agent("a3", 61)])).toBe("wake");
	});

	it("goes under the newest message until the user speaks again", () => {
		expect(place(55)).toBe("a2");
		expect(place(35, HISTORY.slice(0, 3))).toBe("wake");
	});

	it("leaves out a swarm that ended before the loaded history", () => {
		expect(place(35, HISTORY.slice(4))).toBeUndefined();
		expect(place(35, [])).toBeUndefined();
	});
});

describe("endedSwarmRecords", () => {
	const earlier = { swarmId: "s0", startedAt: 1, endedAt: 5, goal: "First", tasks: [], workerCount: 2 };

	it("lists the latest swarm only once it has ended", () => {
		const running = swarmView({ goal: "Second", members: [swarmMember("api")], earlierSwarms: [earlier] });
		expect(endedSwarmRecords(running)).toEqual([earlier]);
		expect(endedSwarmRecords({ ...running, phase: { kind: "ended", at: 9 } })).toEqual([
			earlier,
			{ swarmId: "swarm-1", endedAt: 9, goal: "Second", tasks: [], workerCount: 1 },
		]);
		expect(endedSwarmRecords(null)).toEqual([]);
	});
});
