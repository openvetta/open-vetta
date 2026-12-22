// @vitest-environment jsdom
/** 用户敲 `/` → 蜂巢技能收成一行总入口 → 进二级挑一个；只有一个时直接选；会话不能开蜂群时置灰、选不中。 */
import type { SkillInfo } from "@preload/api";
import { i18n, initI18n } from "@shared/i18n";
import { activeSessionAtom, currentScenarioAtom } from "@shared/store/atoms";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPanel } from "./CommandPanel";

const ALL_SKILLS: SkillInfo[] = [
	{ name: "review", description: "Review code", type: "skill", source: "user" },
	{ name: "relay", description: "Relay work", type: "skill", source: "user", swarm: { color: 1 } },
	{ name: "swarm", alias: "Swarm", description: "Use a swarm", type: "skill", source: "builtin", swarm: { color: 0 } },
];

let skills = ALL_SKILLS;
vi.mock("../../hooks/useSkillList", () => ({
	useSkillList: ({ filter }: { filter: string }) => ({ items: skills.filter((skill) => skill.name.includes(filter)) }),
}));
vi.mock("../../hooks/useConnectorGrid", () => ({ useConnectorGrid: () => ({ items: [], columns: 4 }) }));
vi.mock("../../hooks/useSkillIconMap", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../hooks/useSkillIconMap")>()),
	useSkillIconMap: () => new Map(),
}));
vi.mock("../useInputActionBarModel", () => ({
	useInputActionBarModel: () => ({ builtins: [], items: [], actions: { toggleItem: () => undefined } }),
}));
vi.stubGlobal(
	"ResizeObserver",
	class {
		observe(): void {}
		disconnect(): void {}
	},
);
Element.prototype.scrollIntoView = () => undefined;
initI18n();

function installVetta({ switchOn, sessionHasSwarm }: { switchOn: boolean; sessionHasSwarm: boolean }): void {
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			config: { get: async () => ({ experimental: { swarm: switchOn } }) },
			session: { swarm: { available: async () => sessionHasSwarm } },
			mcp: { listReferenceable: async () => [] },
		},
	});
}

function press(key: string): void {
	act(() => {
		document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	});
}

const entryTitle = () => i18n.t("chat:slashPanel.swarm.entryCount", { count: 2 });

function renderPanel(filter = "/") {
	const panel = { closeCount: 0 };
	const selected: { name: string; icon?: string }[] = [];
	const element = (nextFilter: string) => (
		<CommandPanel
			open
			onClose={() => {
				panel.closeCount += 1;
			}}
			onSelect={(skill, icon) => selected.push({ name: skill.name, ...(icon ? { icon } : {}) })}
			onSelectConnector={() => undefined}
			filter={nextFilter}
			cwd="/workspace/demo"
			allowCompaction={false}
		/>
	);
	const view = render(element(filter));
	return { selected, panel, type: (nextFilter: string) => view.rerender(element(nextFilter)) };
}

const rowTitles = () => [...document.querySelectorAll("[data-index]")].map((row) => row.getAttribute("title"));
const beeColor = (title: string) =>
	decodeURIComponent(screen.getByTitle(title).querySelector("img")?.getAttribute("src") ?? "").match(
		/<rect[^>]*fill="(#[0-9A-F]{6})" fill-opacity="1"\/>/,
	)?.[1];

beforeEach(() => {
	skills = ALL_SKILLS;
	const store = getDefaultStore();
	store.set(activeSessionAtom, { cwd: "/workspace/demo", runtimeId: "session-1", sessionPath: "/s/1.jsonl" });
	store.set(currentScenarioAtom, "conversation");
});
afterEach(() => {
	getDefaultStore().set(activeSessionAtom, null);
	getDefaultStore().set(currentScenarioAtom, null);
});

describe("斜杠面板里的蜂巢技能", () => {
	it("多个蜂巢技能在顶层只占一行；回车进二级，内置在前、各带自己的蜜蜂，选中时带着这只蜜蜂", () => {
		installVetta({ switchOn: true, sessionHasSwarm: true });
		const { selected, panel } = renderPanel();

		expect(rowTitles()).toEqual([entryTitle(), "Review code"]);
		// 入口在「技能」分组之上，不归在它下面。
		const text = document.body.textContent ?? "";
		expect(text.indexOf(i18n.t("chat:slashPanel.swarm.title"))).toBeLessThan(
			text.indexOf(i18n.t("chat:slashPanel.skillsSection")),
		);
		press("Enter");
		expect(rowTitles()).toEqual(["Use a swarm", "Relay work"]);
		expect(beeColor("Use a swarm")).toBe("#F5B82E");
		expect(beeColor("Relay work")).toBe("#22C7E8");
		const relayBee = screen.getByTitle("Relay work").querySelector("img")?.getAttribute("src");

		press("ArrowDown");
		press("Enter");
		expect(selected).toEqual([{ name: "relay", icon: relayBee }]);

		press("Escape");
		expect(panel.closeCount).toBe(0);
		expect(rowTitles()).toEqual([entryTitle(), "Review code"]);
		press("Escape");
		expect(panel.closeCount).toBe(1);
	});

	it("在二级里继续输入只过滤蜂巢技能，没命中时仍留在二级", () => {
		installVetta({ switchOn: true, sessionHasSwarm: true });
		const { type } = renderPanel();
		fireEvent.click(screen.getByTitle(entryTitle()));

		type("/rel");
		expect(rowTitles()).toEqual(["Relay work"]);
		type("/review");
		expect(rowTitles()).toEqual([]);
		expect(screen.getByText(i18n.t("chat:slashPanel.emptyNoMatch"))).toBeTruthy();
	});

	it("只有内置「蜂巢」时没有二级，选中这一行就是选它", () => {
		skills = ALL_SKILLS.filter((skill) => skill.name !== "relay");
		installVetta({ switchOn: true, sessionHasSwarm: true });
		const { selected } = renderPanel();

		expect(rowTitles()).toEqual(["Use a swarm", "Review code"]);
		expect(screen.getByTitle("Use a swarm").textContent).toContain(i18n.t("chat:slashPanel.swarm.title"));
		press("Enter");
		expect(selected.map(({ name }) => name)).toEqual(["swarm"]);
	});

	it("在顶层直接输入名字就能命中具体的蜂巢技能，不必先进二级", () => {
		installVetta({ switchOn: true, sessionHasSwarm: true });
		const { selected } = renderPanel("/re");

		expect(rowTitles()).toEqual(["Relay work", "Review code"]);
		press("Enter");
		expect(selected.map(({ name }) => name)).toEqual(["relay"]);
	});

	it("会话创建时没开蜂群：入口置灰并说明原因，点击和回车都进不去，搜索命中的也选不中，普通技能照常", async () => {
		installVetta({ switchOn: true, sessionHasSwarm: false });
		const { selected, type } = renderPanel();
		const reason = i18n.t("chat:slashPanel.swarm.unavailable.session");

		expect(await screen.findByText(reason)).toBeTruthy();
		expect(screen.getByTitle(reason).getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(screen.getByTitle(reason));
		press("Enter");
		expect(rowTitles()).toEqual([reason, "Review code"]);

		type("/re");
		fireEvent.click(screen.getByTitle("Relay work"));
		press("Enter");
		fireEvent.click(screen.getByTitle("Review code"));
		expect(selected.map(({ name }) => name)).toEqual(["review"]);
	});

	it("蜂群开关关闭、或不是桌面对话 / 项目会话时说明对应原因", async () => {
		installVetta({ switchOn: false, sessionHasSwarm: false });
		const first = render(
			<CommandPanel open onClose={() => undefined} onSelect={() => undefined} onSelectConnector={() => undefined} filter="/" />,
		);
		expect(await screen.findByText(i18n.t("chat:slashPanel.swarm.unavailable.switchedOff"))).toBeTruthy();
		first.unmount();

		getDefaultStore().set(currentScenarioAtom, "im-claw");
		render(<CommandPanel open onClose={() => undefined} onSelect={() => undefined} onSelectConnector={() => undefined} filter="/" />);
		await waitFor(() => expect(screen.getByText(i18n.t("chat:slashPanel.swarm.unavailable.scenario"))).toBeTruthy());
	});
});
