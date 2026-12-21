// @vitest-environment jsdom
/** 草稿里带蜂巢技能、而这个会话开不了蜂群 → 不发送、草稿留着、提示原因；其他情况照常发送。 */
import type { InputSegment } from "@shared/lib/input-tokens";
import { i18n, initI18n } from "@shared/i18n";
import { currentScenarioAtom, inputSegmentsAtom } from "@shared/store/atoms";
import { toastsAtom } from "@shared/store/toast-atoms";
import { renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it } from "vitest";
import { useSwarmSkillSendGate } from "./useSwarmAvailability";

initI18n();

const store = getDefaultStore();

function installVetta(sessionHasSwarm: boolean): void {
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			config: { get: async () => ({}) },
			session: { swarm: { available: async () => sessionHasSwarm } },
			skills: {
				list: async () => [
					{ name: "review", description: "", type: "skill", source: "user" },
					{ name: "relay", alias: "接力", description: "", type: "skill", source: "user", swarm: { color: 1 } },
				],
			},
		},
	});
}

async function send(segments: InputSegment[]): Promise<boolean> {
	store.set(inputSegmentsAtom, segments);
	const { result } = renderHook(() => useSwarmSkillSendGate("session-1", "/workspace"));
	return result.current();
}

beforeEach(() => {
	store.set(toastsAtom, []);
	store.set(currentScenarioAtom, "conversation");
});

describe("蜂巢技能发送拦截", () => {
	it("会话开不了蜂群时拦下带蜂巢技能的草稿，并说明原因", async () => {
		installVetta(false);

		expect(await send([{ kind: "skill", name: "relay" }, { kind: "text", text: " 查一下" }])).toBe(true);
		expect(store.get(toastsAtom).map(({ title, message }) => ({ title, message }))).toEqual([
			{
				title: i18n.t("chat:slashPanel.swarm.blockedTitle", { name: "接力" }),
				message: i18n.t("chat:slashPanel.swarm.unavailable.session"),
			},
		]);
		expect(store.get(inputSegmentsAtom)).toHaveLength(2);
	});

	it("普通技能、能开蜂群的会话都照常发送", async () => {
		installVetta(false);
		expect(await send([{ kind: "skill", name: "review" }])).toBe(false);

		installVetta(true);
		expect(await send([{ kind: "skill", name: "relay" }])).toBe(false);
		expect(store.get(toastsAtom)).toEqual([]);
	});
});
