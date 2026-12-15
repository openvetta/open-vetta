// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getProviderIcon } from "@vetta-org/theme-ui/shared";
import { localModelsConfigAtom, teamMemberModelsAtom } from "@shared/store/atoms";
import type {
	TeamMemberModelPreference,
	TeamMemberModelSelection,
} from "../../../../../shared/agent-team-member-model";
import teams from "../../../../../shared/i18n/locales/zh/agent-teams.json";
import common from "../../../../../shared/i18n/locales/zh/common.json";
import { ModelSelectorFooterProvider, type ModelSelectorFooterValue } from "../../components/model-selector-footer";
import { TeamModelSelector } from "./TeamModelSelector";
import type { TeamComposerViewModel } from "./teamChatModel";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));

const i18n = createInstance();
await i18n.init({
	lng: "zh",
	resources: { zh: { "agent-teams": teams, common } },
	interpolation: { escapeValue: false },
});
const config = {
	providers: {
		provider: {
			icon: "deepseek",
			models: [
				{ id: "a", name: "Model A", reasoning: true, reasoningLevels: ["low", "high"], defaultReasoningLevel: "low" },
				{ id: "b", name: "Model B", reasoning: true, reasoningLevels: ["low", "high"], defaultReasoningLevel: "high" },
				{ id: "c", name: "Model C" },
			],
		},
	},
};
const members: TeamComposerViewModel["members"] = [
	{
		id: "leader",
		kind: "agent",
		name: "负责人",
		avatar: "/leader.webp",
		handle: "leader",
		blueprintId: "builder",
		selected: false,
		status: "working",
	},
	{
		id: "builder",
		kind: "agent",
		name: "开发者",
		avatar: "/builder.webp",
		handle: "builder",
		blueprintId: "builder",
		selected: false,
		status: "idle",
	},
];
const baseModel: TeamComposerViewModel = {
	teamId: "team",
	activeSessionId: "session",
	members,
	draft: "",
	history: [],
	attachments: [],
	canSend: false,
	editorEnabled: true,
	workspace: null,
	projectCwd: null,
	status: "ready",
	modelKey: "provider/a",
	reasoning: "low",
	labels: { leaderRoute: "", memberRoleFallback: "", placeholder: "", attachFile: "", attachImage: "" },
};
let saved: Readonly<Record<string, TeamMemberModelPreference>>;
let listeners: Set<(teamId: string) => void>;
const list = vi.fn(async () => ({ ...saved }));
const save = vi.fn(async (_teamId: string, memberId: string, selection: TeamMemberModelSelection | null) => {
	const next = { ...saved };
	if (selection) next[memberId] = { ...selection, agentProfileId: memberId };
	else delete next[memberId];
	saved = next;
	for (const listener of listeners) listener("team");
	return next;
});

beforeEach(() => {
	saved = { leader: { modelKey: "provider/b", reasoning: "high", agentProfileId: "leader" } };
	listeners = new Set();
	list.mockClear();
	save.mockClear();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	HTMLElement.prototype.scrollIntoView = vi.fn();
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			models: { get: async () => config },
			agentTeams: {
				listMemberModels: list,
				setMemberModel: save,
				onChanged: () => () => undefined,
				onMemberModelsChanged: (listener: (teamId: string) => void) => {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
			},
		},
	});
});
afterEach(() => vi.unstubAllGlobals());

function mount(teamMembers = members, footer: ModelSelectorFooterValue | null = null) {
	const store = createStore();
	store.set(localModelsConfigAtom, config);
	function Conversation() {
		const [selection, setSelection] = useState({ modelKey: "provider/a", reasoning: "low" });
		return (
			<TeamModelSelector
				model={{ ...baseModel, ...selection, members: teamMembers }}
				actions={{
					selectModel: async (modelKey, reasoning) => {
						setSelection({ modelKey, reasoning: reasoning ?? "" });
					},
					selectReasoning: async (reasoning) => {
						setSelection((current) => ({ ...current, reasoning }));
					},
				}}
			/>
		);
	}
	render(
		<Provider store={store}>
			<I18nextProvider i18n={i18n}>
				<ModelSelectorFooterProvider value={footer}>
					<Conversation />
				</ModelSelectorFooterProvider>
			</I18nextProvider>
		</Provider>,
	);
	return store;
}

async function openMenu(name: RegExp | string = /^(选择模型|按成员配置|Model A)/) {
	const user = userEvent.setup();
	await user.click(await screen.findByRole("button", { name }));
	return user;
}

const targetColumn = () => screen.getByRole("group", { name: "团队模型" });
const target = (name: string) => within(targetColumn()).getByRole("menuitem", { name: new RegExp(`^${name}`) });
const modelItem = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}\\b`) });

describe("team model selector", () => {
	it("summarizes the team on the composer trigger like the single-agent picker", async () => {
		saved = {};
		mount();
		const trigger = await screen.findByRole("button", { name: /^Model A/ });
		expect(within(trigger).getByRole("presentation", { hidden: true }).getAttribute("src")).toBe(
			getProviderIcon("deepseek"),
		);
		expect(trigger.textContent).toContain("低");
	});

	it("does not imply one provider icon when members use different models", async () => {
		mount();
		const trigger = await screen.findByRole("button", { name: "按成员配置" });
		expect(within(trigger).queryByRole("presentation", { hidden: true })).toBeNull();
	});

	it("keeps the provider icon when every member independently pins the same model", async () => {
		saved = Object.fromEntries(members.map((member) => [member.id, { agentProfileId: member.id, modelKey: "provider/b" }]));
		mount();
		const trigger = await screen.findByRole("button", { name: "按成员配置" });
		expect(within(trigger).getByRole("presentation", { hidden: true })).toBeTruthy();
	});

	it("opens the same searchable menu with a column for the default and each member", async () => {
		mount();
		await openMenu();
		expect(screen.getByRole("menu")).toBeTruthy();
		expect(screen.getByRole("searchbox")).toBeTruthy();
		expect(target("会话默认").getAttribute("aria-current")).toBe("true");
		expect(target("会话默认").textContent).toContain("Model A · 低");
		expect(target("负责人").textContent).toContain("Model B · 高");
		expect(target("开发者").textContent).toContain("跟随会话默认");
		expect(target("负责人").querySelector("img")?.getAttribute("src")).toBe("/leader.webp");
		expect(modelItem("Model A").getAttribute("aria-current")).toBe("true");
		expect(screen.getByRole("status").textContent).toContain("切换仅影响跟随默认的 1 位成员");
	});

	it("puts the input bar's sandbox permission in the menu footer like the single-agent picker", async () => {
		mount(members, {
			active: true,
			executionMode: {
				open: false,
				disabled: false,
				selectedOption: {
					mode: "full-access",
					icon: "icon-[solar--shield-cross-linear]",
					label: "完全访问",
					title: "完全访问",
					disabled: false,
					selected: true,
				},
				options: [],
				onOpenChange: vi.fn(),
				onSelect: vi.fn(),
			},
		});
		expect(screen.queryByRole("button", { name: /完全访问/ })).toBeNull();
		await openMenu();
		expect(screen.getByRole("button", { name: /完全访问/ })).toBeTruthy();
	});

	it("opens the models settings page from the footer and closes the menu", async () => {
		navigate.mockClear();
		mount();
		const user = await openMenu();
		await user.click(screen.getByRole("button", { name: "打开模型设置" }));
		expect(navigate).toHaveBeenCalledWith({ to: "/settings/$tab", params: { tab: "models" }, search: {} });
		await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull());
	});

	it("changes the conversation default without touching member preferences and keeps the menu open", async () => {
		mount();
		const user = await openMenu();
		await user.click(modelItem("Model C"));
		await waitFor(() => expect(target("会话默认").textContent).toContain("Model C"));
		expect(target("开发者").textContent).toContain("跟随会话默认");
		expect(screen.getByRole("searchbox")).toBeTruthy();
		expect(save).not.toHaveBeenCalled();
		await user.keyboard("{Escape}");
		expect(screen.getByRole("button", { name: "按成员配置" })).toBeTruthy();
	});

	it("pins a member with the model's default reasoning, then restores inheritance", async () => {
		saved = {};
		const store = mount();
		const user = await openMenu();
		await user.click(target("开发者"));
		expect(target("开发者").getAttribute("aria-current")).toBe("true");
		expect(screen.getByRole("menuitem", { name: "跟随会话默认" }).getAttribute("aria-current")).toBe("true");
		expect(screen.getByRole("status").textContent).toContain("此成员的设置适用于团队所有会话");
		await user.click(modelItem("Model B"));
		await waitFor(() => expect(saved.builder).toMatchObject({ modelKey: "provider/b", reasoning: "high" }));
		expect(store.get(teamMemberModelsAtom).team?.models?.builder?.modelKey).toBe("provider/b");
		await waitFor(() => expect(target("开发者").textContent).toContain("Model B · 高"));
		expect(screen.getByRole("button", { name: "按成员配置" })).toBeTruthy();

		await user.click(screen.getByRole("menuitem", { name: "跟随会话默认" }));
		await waitFor(() => expect(saved.builder).toBeUndefined());
		await waitFor(() => expect(target("开发者").textContent).toContain("跟随会话默认"));
	});

	it("edits reasoning for the selected target from the reasoning column", async () => {
		mount();
		const user = await openMenu();
		await user.click(screen.getByRole("menuitem", { name: "高" }));
		await waitFor(() => expect(target("会话默认").textContent).toContain("Model A · 高"));
		await user.click(target("负责人"));
		await user.click(screen.getByRole("menuitem", { name: "低" }));
		await waitFor(() => expect(saved.leader).toMatchObject({ modelKey: "provider/b", reasoning: "low" }));
	});

	it("hides the reasoning column for a member who follows the default", async () => {
		mount();
		const user = await openMenu();
		await user.click(target("开发者"));
		expect(screen.queryByRole("menuitem", { name: "低" })).toBeNull();
	});

	it("searches across providers and returns to the default target after closing", async () => {
		mount();
		const user = await openMenu();
		await user.click(target("负责人"));
		await user.type(screen.getByRole("searchbox"), "unmatched");
		expect(screen.getByText(common.modelSelect.noResults)).toBeTruthy();
		await user.click(target("开发者"));
		expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
		await user.keyboard("{Escape}");
		await openMenu("按成员配置");
		expect(target("会话默认").getAttribute("aria-current")).toBe("true");
	});

	it("ignores a second member selection while a save is pending", async () => {
		mount();
		const user = await openMenu();
		let finish!: (models: Readonly<Record<string, TeamMemberModelPreference>>) => void;
		save.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				}),
		);
		await user.click(target("负责人"));
		await user.click(modelItem("Model C"));
		expect(screen.getByRole("status").textContent).toContain("正在保存");
		await user.click(modelItem("Model A"));
		expect(save).toHaveBeenCalledTimes(1);
		await act(async () => {
			saved = { leader: { agentProfileId: "leader", modelKey: "provider/c" } };
			finish(saved);
		});
		await waitFor(() => expect(target("负责人").textContent).toContain("Model C"));
	});

	it("opens immediately with loading feedback and disabled members", async () => {
		let finish!: (models: Readonly<Record<string, TeamMemberModelPreference>>) => void;
		list.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				}),
		);
		mount();
		await openMenu("选择模型");
		expect(screen.getByRole("status").textContent).toContain("正在读取成员模型");
		expect(target("负责人").getAttribute("aria-disabled")).toBe("true");
		await act(async () => {
			finish(saved);
		});
		expect(target("负责人").getAttribute("aria-disabled")).toBeNull();
	});

	it("reports save failures with a retry and reflects external changes in the open menu", async () => {
		mount();
		const user = await openMenu();
		save.mockRejectedValueOnce(new Error("disk full"));
		await user.click(target("负责人"));
		await user.click(modelItem("Model C"));
		expect((await screen.findByRole("alert")).textContent).toContain("disk full");
		expect(modelItem("Model B").getAttribute("aria-current")).toBe("true");
		await user.click(screen.getByRole("button", { name: "重新加载" }));
		await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
		saved = { leader: { agentProfileId: "leader", modelKey: "provider/c" } };
		act(() => {
			for (const listener of listeners) listener("team");
		});
		await waitFor(() => expect(modelItem("Model C").getAttribute("aria-current")).toBe("true"));
	});

	it("flags unavailable models and recovers by following the default", async () => {
		saved = { leader: { agentProfileId: "leader", modelKey: "provider/retired" } };
		mount();
		const user = await openMenu();
		expect(within(target("负责人")).getByText("provider/retired").className).toContain("text-destructive");
		await user.click(target("负责人"));
		expect(screen.getByRole("alert").textContent).toContain("provider/retired 当前不可用");
		await user.click(screen.getByRole("menuitem", { name: "跟随会话默认" }));
		await waitFor(() => expect(saved).toEqual({}));
		expect(screen.queryByRole("alert")).toBeNull();
	});
});
