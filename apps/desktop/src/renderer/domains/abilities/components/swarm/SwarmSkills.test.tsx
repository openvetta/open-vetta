// @vitest-environment jsdom
/**
 * 能力页「个人」→ 蜂巢技能单列一组（内置在前）→ 表单新建写出的文件 → 内置只读、复制为我的技能 → 同名提示改名 → 删除二次确认。
 * 宿主是内存假实现，但写文件用主进程同一份渲染（swarm-skill-document），断言的是真正落盘的内容。
 */
import type {
	InstalledSkill,
	OpenMarketplaceCatalog,
	SkillInfo,
	SwarmSkillCreateInput,
	SwarmSkillDocument,
	SwarmSkillUpdateInput,
} from "@preload/api";
import { i18n, initI18n } from "@shared/i18n";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderNewSwarmSkill } from "../../../../../main/skills/swarm-skill-document";
import { useAbilitiesModel } from "../../hooks/useAbilitiesModel";
import { AbilitiesPageView } from "../AbilitiesPageView";

vi.mock("@shared/tour", () => ({ CapabilitiesTour: () => null }));
vi.mock("../AbilityMcpDialogs", () => ({ AbilityMcpDialogs: () => null }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => undefined }));
vi.mock("@shared/store/atoms", async () => {
	const { atom } = await import("jotai");
	return { languageAtom: atom("en"), pluginI18nByIdAtom: atom({}) };
});

const BUILTIN: SwarmSkillDocument = {
	name: "swarm",
	displayName: "Swarm",
	description: "Have the queen use a swarm",
	color: 0,
	body: "# Swarm\n\nSplit the work.",
	content: "---\nname: swarm\n---\n\n# Swarm\n\nSplit the work.\n",
	builtin: true,
};

/** 用户技能目录：名字 → 写出的 SKILL.md。 */
let files: Map<string, string>;
let uninstalled: string[];
let notifyChanged: () => void;

function installHost(): void {
	files = new Map();
	uninstalled = [];
	notifyChanged = () => undefined;
	const emptyCatalog: OpenMarketplaceCatalog = { sources: [], snapshots: [], abilities: [], failedSourceIds: [] };
	const userSkill = (name: string): SwarmSkillDocument | null => {
		const content = files.get(name);
		if (!content) return null;
		const color = Number(/vetta-swarm: "(\d+)"/.exec(content)?.[1]);
		const description = /description: (.*)/.exec(content)?.[1] ?? "";
		return { name, description, color, body: content.split("---\n\n")[1]?.trim() ?? "", content, builtin: false };
	};
	const create = async (input: SwarmSkillCreateInput) => {
		if (input.name === "swarm" || files.has(input.name)) {
			throw new Error(`Error invoking remote method: Error: [SWARM_SKILL_EXISTS] "${input.name}" exists`);
		}
		files.set(input.name, renderNewSwarmSkill(input));
		notifyChanged();
		return userSkill(input.name);
	};
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			abilities: {
				getLedger: async () => ({}),
				listLocalPresentations: async () => ({}),
				getOpenMcpSetupStatus: async () => ({}),
				listOpenMarketplaces: async () => emptyCatalog,
				refreshOpenMarketplaces: async () => emptyCatalog,
				onOpenMarketplacesUpdated: () => () => undefined,
			},
			skills: {
				getMarketManifest: async (): Promise<Record<string, InstalledSkill>> =>
					Object.fromEntries(
						[...files.keys()].map((name) => [
							name,
							{ name, version: "1.0.0", installedAt: "", source: "custom", enabled: true, type: "skill", description: "" },
						]),
					),
				list: async (): Promise<SkillInfo[]> => [
					{ name: "swarm", alias: "Swarm", description: BUILTIN.description, type: "skill", source: "builtin", swarm: { color: 0 } },
					...[...files.keys()].map((name) => ({
						name,
						description: userSkill(name)?.description ?? "",
						type: "skill" as const,
						source: "user",
						swarm: { color: userSkill(name)?.color ?? 0 },
					})),
				],
				readSwarm: async (name: string) => (name === "swarm" ? BUILTIN : userSkill(name)),
				createSwarm: create,
				updateSwarm: async (input: SwarmSkillUpdateInput) => userSkill(input.name),
				convertSwarmToRegular: async () => undefined,
				uninstall: async (name: string) => {
					uninstalled.push(name);
					files.delete(name);
				},
				onChanged: (handler: () => void) => {
					notifyChanged = handler;
					return () => undefined;
				},
			},
			plugins: { listAll: async () => [] },
			mcp: { get: async () => ({ mcpServers: {} }) },
		},
	});
}

function Page(): JSX.Element {
	return <AbilitiesPageView model={useAbilitiesModel({ initialScope: "mine" })} />;
}

const sections = () =>
	screen.queryAllByRole("heading", { level: 2 }).map((heading) => [
		heading.textContent,
		Array.from(heading.closest("section")?.querySelectorAll("h3") ?? [], (title) => title.textContent),
	]);

const stage = () => screen.getByRole("dialog");

beforeEach(async () => {
	installHost();
	initI18n();
	await i18n.changeLanguage("en");
});
afterEach(() => vi.restoreAllMocks());

describe("能力页的蜂巢技能", () => {
	it("新建：表单写出带标记、只能由用户调用的 SKILL.md，之后单列在蜂巢技能组里，内置在前", async () => {
		const user = userEvent.setup();
		render(<Page />);
		await waitFor(() => expect(sections()).toEqual([["Swarm skills", ["Swarm"]]]));

		await user.click(within(screen.getByRole("heading", { name: "Swarm skills" }).closest("section")!).getByRole("button", { name: /New/ }));
		await user.type(within(stage()).getByPlaceholderText("my-swarm"), "parallel-research");
		await user.type(within(stage()).getByPlaceholderText(/One line/), "Read-only workers research in parallel");
		await user.click(within(stage()).getByRole("radio", { name: "Color 5" }));
		await user.type(within(stage()).getByRole("textbox", { name: "Body (Markdown)" }), "Split the question.");
		await user.click(within(stage()).getByRole("button", { name: "Save" }));

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(files.get("parallel-research")).toBe(
			[
				"---",
				"name: parallel-research",
				"description: Read-only workers research in parallel",
				"disable-model-invocation: true",
				"metadata:",
				'  vetta-swarm: "5"',
				"---",
				"",
				"Split the question.",
				"",
			].join("\n"),
		);
		await waitFor(() => expect(sections()[0]).toEqual(["Swarm skills", ["Swarm", "parallel-research"]]));
		expect(sections().some(([title]) => title === "My skills")).toBe(false);
	});

	it("内置「蜂巢」只读，入口是「复制为我的技能」，复制出的副本写进用户目录", async () => {
		const user = userEvent.setup();
		render(<Page />);
		await user.click(await screen.findByRole("button", { name: /Swarm Built-in|Swarm/ }));

		expect(await within(stage()).findByText(/Split the work\./)).toBeTruthy();
		expect(within(stage()).queryByRole("textbox")).toBeNull();
		expect(within(stage()).queryByRole("button", { name: "Save" })).toBeNull();

		await user.click(within(stage()).getByRole("button", { name: "Copy as my skill" }));
		expect((within(stage()).getByPlaceholderText("my-swarm") as HTMLInputElement).value).toBe("swarm-copy");
		await user.click(within(stage()).getByRole("button", { name: "Save" }));

		await waitFor(() => expect(files.get("swarm-copy")).toContain("Split the work."));
		expect(files.get("swarm-copy")).toContain("disable-model-invocation: true");
	});

	it("同名已存在时提示改名，不关表单也不覆盖", async () => {
		const user = userEvent.setup();
		render(<Page />);
		await user.click(await screen.findByRole("button", { name: /^New$/ }));
		await user.type(within(stage()).getByPlaceholderText("my-swarm"), "swarm");
		await user.type(within(stage()).getByPlaceholderText(/One line/), "Mine");
		await user.type(within(stage()).getByRole("textbox", { name: "Body (Markdown)" }), "Mine.");
		await user.click(within(stage()).getByRole("button", { name: "Save" }));

		expect((await within(stage()).findByRole("alert")).textContent).toBe(
			i18n.t("abilities:swarm.stage.errors.exists", { name: "swarm" }),
		);
		expect(files.size).toBe(0);
	});

	it("删除沿用卸载，要再确认一次", async () => {
		files.set(
			"relay",
			renderNewSwarmSkill({ name: "relay", description: "Relay work", color: 2, body: "Hand off." }),
		);
		const user = userEvent.setup();
		render(<Page />);
		await user.click(await screen.findByRole("button", { name: /relay/ }));
		await within(stage()).findByDisplayValue("Relay work");

		await user.click(within(stage()).getByRole("button", { name: "Delete" }));
		expect(uninstalled).toEqual([]);
		await user.click(within(stage()).getAllByRole("button", { name: "Delete" }).at(0)!);

		await waitFor(() => expect(uninstalled).toEqual(["relay"]));
	});
});
