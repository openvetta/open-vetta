// @vitest-environment jsdom
/** 新会话页的「团队协作」：选蜂巢写进草稿，选不使用则取下它；`/` 面板插入的技能也反映在这里。 */
import type { SkillInfo } from "@preload/api";
import { i18n, initI18n } from "@shared/i18n";
import { currentScenarioAtom, inputSegmentsAtom } from "@shared/store/atoms";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NewSessionSwarmSelector } from "./NewSessionSwarmSelector";
import { useNewSessionSwarm } from "./useNewSessionSwarm";

const SKILLS: SkillInfo[] = [
	{ name: "review", description: "Review code", type: "skill", source: "user" },
	{ name: "relay", alias: "Relay", description: "Relay work", type: "skill", source: "user", swarm: { color: 1 } },
	{ name: "swarm", alias: "Hive", description: "Use a swarm", type: "skill", source: "builtin", swarm: { color: 0 } },
];
vi.mock("../../hooks/useSkillList", () => ({ useSkillList: () => ({ items: SKILLS, loading: false }) }));
vi.mock("../input-bar/editor/inputEditorHandle", async () => {
	const { inputSegmentsAtom: segments } = await import("@shared/store/atoms");
	const { getDefaultStore: store } = await import("jotai");
	return {
		focusInputEditor: () => undefined,
		replaceInputSegments: (next: never[]) => store().set(segments, next),
	};
});
initI18n();

let swarmOn = true;
let withoutSwarm = false;

function Harness(): JSX.Element {
	const model = useNewSessionSwarm("/repo");
	withoutSwarm = model.off;
	return <NewSessionSwarmSelector {...model} />;
}

const store = getDefaultStore();
const label = (key: "trigger" | "triggerTitle" | "off" | "offDescription"): string =>
	i18n.t(`chat:newSession.swarmSelector.${key}` as const);
const trigger = () => screen.getByRole("button", { name: label("triggerTitle"), hidden: true });
async function pick(name: string): Promise<void> {
	fireEvent.keyDown(trigger(), { key: "Enter" });
	fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: new RegExp(name) }));
}

beforeEach(() => {
	swarmOn = true;
	Object.assign(window, { vetta: { config: { get: async () => ({ experimental: { swarm: swarmOn } }) } } });
	store.set(currentScenarioAtom, "conversation");
	store.set(inputSegmentsAtom, [{ kind: "text", text: "do it" }]);
	render(<Harness />);
});

describe("NewSessionSwarmSelector", () => {
	it("lists only swarm skills, built-in first, then the choice without one", async () => {
		fireEvent.keyDown(trigger(), { key: "Enter" });
		const items = await screen.findAllByRole("menuitemcheckbox");
		expect(items.map((item) => item.textContent)).toEqual([
			"HiveUse a swarm",
			"RelayRelay work",
			`${label("off")}${label("offDescription")}`,
		]);
	});

	it("puts the chosen swarm in the draft; choosing none takes it out and creates the session without a swarm", async () => {
		await pick("Relay");
		expect(store.get(inputSegmentsAtom)[0]).toMatchObject({ kind: "skill", name: "relay" });
		expect(trigger().textContent).toBe("Relay");
		expect(withoutSwarm).toBe(false);

		await pick(label("off"));
		expect(store.get(inputSegmentsAtom)).toEqual([{ kind: "text", text: "do it" }]);
		expect(trigger().textContent).toBe(label("off"));
		expect(withoutSwarm).toBe(true);

		// Picked from the `/` panel afterwards: the draft wins.
		act(() => store.set(inputSegmentsAtom, [{ kind: "skill", name: "swarm" }]));
		expect(trigger().textContent).toBe("Hive");
		expect(withoutSwarm).toBe(false);
	});

	it("clicking the current choice again leaves it to the model", async () => {
		await pick(label("off"));
		await pick(label("off"));
		expect(withoutSwarm).toBe(false);
		expect(trigger().textContent).toBe(label("trigger"));
	});

	it("says why and disables the choices when the swarm is turned off in settings", async () => {
		swarmOn = false;
		fireEvent.keyDown(trigger(), { key: "Enter" });
		await screen.findByText(i18n.t("chat:slashPanel.swarm.unavailable.switchedOff"));
		await waitFor(() => {
			for (const item of screen.getAllByRole("menuitemcheckbox")) {
				expect(item.getAttribute("aria-disabled")).toBe("true");
			}
		});
	});
});
