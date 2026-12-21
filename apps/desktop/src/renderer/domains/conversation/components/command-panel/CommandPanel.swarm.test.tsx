// @vitest-environment jsdom
/** 用户敲 `/` → 蜂巢技能单列一组、每项是它的蜜蜂 → 会话不能开蜂群时整组置灰、选不中。 */
import type { SkillInfo } from "@preload/api";
import { i18n, initI18n } from "@shared/i18n";
import { activeSessionAtom, currentScenarioAtom } from "@shared/store/atoms";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPanel } from "./CommandPanel";

const SKILLS: SkillInfo[] = [
	{ name: "review", description: "Review code", type: "skill", source: "user" },
	{ name: "relay", description: "Relay work", type: "skill", source: "user", swarm: { color: 1 } },
	{ name: "swarm", alias: "Swarm", description: "Use a swarm", type: "skill", source: "builtin", swarm: { color: 0 } },
];

vi.mock("../../hooks/useSkillList", () => ({ useSkillList: () => ({ items: SKILLS }) }));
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

function renderPanel() {
	const selected: { name: string; icon?: string }[] = [];
	render(
		<CommandPanel
			open
			onClose={() => undefined}
			onSelect={(skill, icon) => selected.push({ name: skill.name, ...(icon ? { icon } : {}) })}
			onSelectConnector={() => undefined}
			filter="/"
			cwd="/workspace/demo"
			allowCompaction={false}
		/>,
	);
	return { selected };
}

const rowTitles = () => [...document.querySelectorAll("[data-index]")].map((row) => row.getAttribute("title"));
const beeColor = (title: string) =>
	decodeURIComponent(screen.getByTitle(title).querySelector("img")?.getAttribute("src") ?? "").match(
		/<rect[^>]*fill="(#[0-9A-F]{6})" fill-opacity="1"\/>/,
	)?.[1];

beforeEach(() => {
	const store = getDefaultStore();
	store.set(activeSessionAtom, { cwd: "/workspace/demo", runtimeId: "session-1", sessionPath: "/s/1.jsonl" });
	store.set(currentScenarioAtom, "conversation");
});
afterEach(() => {
	getDefaultStore().set(activeSessionAtom, null);
	getDefaultStore().set(currentScenarioAtom, null);
});

describe("斜杠面板里的蜂巢技能", () => {
	it("单列一组排在普通技能前，内置在前；每项是它的蜜蜂，选中时带着这只蜜蜂", async () => {
		installVetta({ switchOn: true, sessionHasSwarm: true });
		const { selected } = renderPanel();

		expect(screen.getByText(i18n.t("chat:slashPanel.swarm.title"))).toBeTruthy();
		expect(rowTitles()).toEqual(["Use a swarm", "Relay work", "Review code"]);
		expect(beeColor("Use a swarm")).toBe("#F5B82E");
		expect(beeColor("Relay work")).toBe("#22C7E8");

		fireEvent.click(screen.getByTitle("Relay work"));
		expect(selected.map(({ name }) => name)).toEqual(["relay"]);
		expect(selected[0]?.icon).toBe(screen.getByTitle("Relay work").querySelector("img")?.getAttribute("src"));
	});

	it("会话创建时没开蜂群：整组置灰并说明原因，点击和回车都选不中，普通技能照常", async () => {
		installVetta({ switchOn: true, sessionHasSwarm: false });
		const { selected } = renderPanel();

		expect(await screen.findByText(i18n.t("chat:slashPanel.swarm.unavailable.session"))).toBeTruthy();
		expect(screen.getByTitle("Relay work").getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(screen.getByTitle("Relay work"));
		act(() => {
			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
		});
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
