import type { InputSegment } from "@shared/lib/input-tokens";
import { describe, expect, it } from "vitest";
import { withSwarmSkill } from "./swarm-choice";

const NAMES = new Set(["swarm", "relay"]);
const text = (value: string): InputSegment => ({ kind: "text", text: value });

describe("withSwarmSkill", () => {
	it("puts the skill in front of what is typed and keeps other tokens", () => {
		const draft: InputSegment[] = [text("修一下 "), { kind: "skill", name: "review" }, text(" 然后提交")];
		expect(withSwarmSkill(draft, NAMES, { name: "swarm", alias: "蜂巢" })).toEqual([
			{ kind: "skill", name: "swarm", alias: "蜂巢" },
			text(" 修一下 "),
			{ kind: "skill", name: "review" },
			text(" 然后提交"),
		]);
	});

	it("replaces an earlier swarm skill, and taking it out gives the draft back", () => {
		const first = withSwarmSkill([text("任务")], NAMES, { name: "swarm" });
		const second = withSwarmSkill(first, NAMES, { name: "relay" });
		expect(second).toEqual([{ kind: "skill", name: "relay" }, text(" 任务")]);
		expect(withSwarmSkill(second, NAMES, null)).toEqual([text("任务")]);
	});

	it("leaves an empty draft empty again", () => {
		expect(withSwarmSkill(withSwarmSkill([], NAMES, { name: "swarm" }), NAMES, null)).toEqual([]);
	});
});
