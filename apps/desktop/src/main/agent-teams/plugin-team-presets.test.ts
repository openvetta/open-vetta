import { describe, expect, it, vi } from "vitest";
import type { InstalledPlugin } from "../../preload/api-types/plugins.js";
import { pluginBlueprintId } from "../../shared/agent-profiles.js";
import { type BuildPluginAgentPresetsInput, buildPluginAgentPresets } from "../agent-profiles/plugin-agent-presets.js";
import { buildPluginTeamPresets } from "./plugin-team-presets.js";

function logger() {
	return { warn: vi.fn() };
}

function plugin(overrides: Partial<InstalledPlugin> = {}): InstalledPlugin {
	return {
		id: "vetta-ui-design",
		enabled: true,
		defaultLocale: "zh",
		locales: { zh: { "agent.designer.name": "设计师" }, en: { "agent.designer.name": "Designer" } },
		rootPath: "/plugins/vetta-ui-design",
		agent: {
			agents: [
				{
					id: "designer",
					name: "%agent.designer.name%",
					description: "画布设计",
					avatar: "agent/designer.webp",
					systemPromptPath: "agent/designer.md",
				},
			],
		},
		...overrides,
	} as unknown as InstalledPlugin;
}

const readResource = () => "You are the design specialist.";
const readBinaryResource = () => Buffer.from("fake-webp");

/** Teams are assembled from the agents every enabled plugin contributes. */
function buildTeams(input: BuildPluginAgentPresetsInput) {
	return buildPluginTeamPresets(input, buildPluginAgentPresets(input));
}

describe("plugin team presets", () => {
	it("carries the team's i18n keys alongside its default-locale literals", () => {
		const withTeam = plugin({
			locales: {
				zh: {
					"agent.designer.name": "设计师",
					"team.design.name": "设计团队",
					"team.design.description": "出界面",
				},
				en: { "agent.designer.name": "Designer", "team.design.name": "Design Team" },
			},
			agent: {
				agents: plugin().agent!.agents,
				teams: [
					{
						id: "design-team",
						name: "%team.design.name%",
						description: "%team.design.description%",
						members: [{ agent: "designer", responsibility: "Builds the frames." }],
						workflow: "Run this team as a design loop.",
					},
				],
			},
		} as Partial<InstalledPlugin>);

		const teams = buildTeams({
			plugins: [withTeam],
			logger: logger(),
			readResource,
			readBinaryResource,
		});

		expect(teams[0]?.name).toBe("设计团队");
		expect(teams[0]?.description).toBe("出界面");
		expect(teams[0]?.textKeys).toEqual({ nameKey: "team.design.name", descriptionKey: "team.design.description" });
	});

	it("resolves team literals in the UI language, falling back to the plugin default per key", () => {
		const withTeam = plugin({
			locales: {
				zh: {
					"agent.designer.name": "设计师",
					"team.design.name": "设计团队",
					"team.design.description": "出界面",
				},
				en: { "agent.designer.name": "Designer", "team.design.name": "Design Team" },
			},
			agent: {
				agents: plugin().agent!.agents,
				teams: [
					{
						id: "design-team",
						name: "%team.design.name%",
						description: "%team.design.description%",
						members: [{ agent: "designer", responsibility: "Builds the frames." }],
						workflow: "Run this team as a design loop.",
					},
				],
			},
		} as Partial<InstalledPlugin>);

		const teams = buildTeams({
			plugins: [withTeam],
			locale: "en",
			logger: logger(),
			readResource,
			readBinaryResource,
		});

		expect(teams[0]?.name).toBe("Design Team");
		expect(teams[0]?.description).toBe("出界面");
	});

	it("resolves a member of this plugin's own, and drops the team when that member is missing", () => {
		const withTeams = plugin({
			agent: {
				agents: plugin().agent!.agents,
				teams: [
					{
						id: "design-team",
						name: "设计团队",
						members: [{ agent: "designer", responsibility: "Builds the frames." }],
						workflow: "Run this team as a design loop.",
					},
					{
						id: "typo",
						name: "写错了的团队",
						members: [{ agent: "desginer", responsibility: "n/a" }],
					},
				],
			},
		} as Partial<InstalledPlugin>);
		const log = logger();

		const teams = buildTeams({
			plugins: [withTeams],
			logger: log,
			readResource,
			readBinaryResource,
		});

		expect(teams).toHaveLength(1);
		expect(teams[0]?.members[0]?.blueprintId).toBe(pluginBlueprintId("vetta-ui-design", "designer"));
		// 自己插件里的实体引用解析不到就是配置写错了，整支作废才能让作者立刻发现。
		expect(log.warn).toHaveBeenCalled();
	});

	describe("cross-plugin references", () => {
		/** 供货方：只声明角色，不知道谁会引用它。 */
		function provider(overrides: Partial<InstalledPlugin> = {}): InstalledPlugin {
			return {
				id: "preset-agent",
				enabled: true,
				defaultLocale: "zh",
				locales: {},
				rootPath: "/plugins/preset-agent",
				agent: {
					agents: [
						{
							id: "developer",
							name: "开发者",
							systemPrompt: "You implement the plan.",
							roles: ["developer"],
						},
					],
				},
				...overrides,
			} as unknown as InstalledPlugin;
		}

		/** 消费方：队长是自己的人，开发位是个角色槽。 */
		function consumer(member: Record<string, unknown>): InstalledPlugin {
			return plugin({
				agent: {
					agents: plugin().agent!.agents,
					teams: [
						{
							id: "design-team",
							name: "设计团队",
							members: [{ agent: "designer", responsibility: "Owns the visual result." }, member],
						},
					],
				},
			} as Partial<InstalledPlugin>);
		}

		it("fills a role slot from another plugin", () => {
			const teams = buildTeams({
				plugins: [consumer({ role: "developer", responsibility: "Implements it." }), provider()],
				logger: logger(),
				readResource,
				readBinaryResource,
			});

			expect(teams).toHaveLength(1);
			const filled = teams[0]!.members[1]!;
			expect(filled.blueprintId).toBe(pluginBlueprintId("preset-agent", "developer"));
			expect(filled.providerPluginId).toBe("preset-agent");
			expect(filled.role).toBe("developer");
			// 成员 id 由槽位推导，所以这里挂的是角色名而不是解析到的那个人。
			expect(filled.slotKey).toBe("developer");
		});

		it("resolves a provider declared after the consumer in the plugin list", () => {
			// 单趟循环时这一例会失败：消费方先解析，供货方还没进索引。
			const teams = buildTeams({
				plugins: [consumer({ agent: "preset-agent/developer", responsibility: "Implements it." }), provider()],
				logger: logger(),
				readResource,
				readBinaryResource,
			});

			expect(teams[0]?.members[1]?.blueprintId).toBe(pluginBlueprintId("preset-agent", "developer"));
		});

		it("keeps the team but drops the slot when the provider is not installed", () => {
			const log = logger();
			const teams = buildTeams({
				plugins: [consumer({ role: "developer", responsibility: "Implements it." })],
				logger: log,
				readResource,
				readBinaryResource,
			});

			// 引用别人不该拖垮自己：少一名队员，不是少一支团队。
			expect(teams).toHaveLength(1);
			expect(teams[0]?.members).toHaveLength(1);
			expect(log.warn).not.toHaveBeenCalled();
		});

		it("drops the whole team when a slot the consumer marked required is missing", () => {
			const log = logger();
			const teams = buildTeams({
				plugins: [consumer({ role: "developer", responsibility: "Implements it.", optional: false })],
				logger: log,
				readResource,
				readBinaryResource,
			});

			expect(teams).toEqual([]);
			expect(log.warn).toHaveBeenCalled();
		});

		it("loses the slot when the provider is disabled, and gets it back when re-enabled", () => {
			const args = { logger: logger(), readResource, readBinaryResource };
			const team = consumer({ role: "developer", responsibility: "Implements it." });

			const off = buildTeams({ plugins: [team, provider({ enabled: false })], ...args });
			expect(off[0]?.members).toHaveLength(1);

			const on = buildTeams({ plugins: [team, provider()], ...args });
			expect(on[0]?.members).toHaveLength(2);
		});

		it("picks the same provider regardless of plugin order when several offer the role", () => {
			const alt = provider({ id: "zz-other-agents", rootPath: "/plugins/zz-other-agents" });
			const team = consumer({ role: "developer", responsibility: "Implements it." });
			const args = { logger: logger(), readResource, readBinaryResource };

			// 候选按 pluginId 字典序，不按插件目录的枚举顺序——否则同一份配置在两台机器上
			// 会铺出不同的团队。
			const forward = buildTeams({ plugins: [team, provider(), alt], ...args });
			const reversed = buildTeams({ plugins: [alt, provider(), team], ...args });

			expect(forward[0]?.members[1]?.providerPluginId).toBe("preset-agent");
			expect(reversed[0]?.members[1]?.providerPluginId).toBe("preset-agent");
		});

		it("prefers its own agent over another plugin's for the same role", () => {
			const own = plugin({
				agent: {
					agents: [{ ...plugin().agent!.agents![0]!, roles: ["developer"] }],
					teams: [
						{
							id: "design-team",
							name: "设计团队",
							members: [
								{ agent: "designer", responsibility: "Owns the visual result." },
								{ role: "developer", responsibility: "Implements it." },
							],
						},
					],
				},
			} as Partial<InstalledPlugin>);

			const teams = buildTeams({
				plugins: [own, provider()],
				logger: logger(),
				readResource,
				readBinaryResource,
			});

			expect(teams[0]?.members[1]?.providerPluginId).toBe("vetta-ui-design");
		});

		it("gives a borrowed member a brief that lives on the consumer's team", () => {
			const teams = buildTeams({
				plugins: [
					consumer({
						role: "developer",
						responsibility: "Implements it.",
						instructions: "Ship behind a flag; never touch the router.",
					}),
					provider(),
				],
				logger: logger(),
				readResource,
				readBinaryResource,
			});

			const borrowed = teams[0]!.members[1]!;
			expect(borrowed.providerPluginId).toBe("preset-agent");
			// 任务书挂在消费方的团队上，被引用的那一方的人设一个字都没动。
			expect(borrowed.instructions).toBe("Ship behind a flag; never touch the router.");
		});

		it("reads a member brief from the consumer's own package", () => {
			const teams = buildTeams({
				plugins: [
					consumer({
						role: "developer",
						responsibility: "Implements it.",
						instructionsPath: "agent/dev-brief.md",
					}),
					provider(),
				],
				logger: logger(),
				// 任务书从声明团队的那个插件里读，不是从供货方。
				readResource: (plugin, path) =>
					plugin.id === "vetta-ui-design" && path === "agent/dev-brief.md"
						? "Follow the design tokens."
						: readResource(),
				readBinaryResource,
			});

			expect(teams[0]?.members[1]?.instructions).toBe("Follow the design tokens.");
		});

		it("drops a team whose member brief file is missing rather than shipping it silently truncated", () => {
			const log = logger();
			const teams = buildTeams({
				plugins: [
					consumer({ role: "developer", responsibility: "Implements it.", instructionsPath: "agent/gone.md" }),
					provider(),
				],
				logger: log,
				readResource: (_plugin, path) => (path === "agent/gone.md" ? undefined : "prompt"),
				readBinaryResource,
			});

			expect(teams).toEqual([]);
			expect(log.warn).toHaveBeenCalled();
		});

		it("refuses a team whose leader resolves to another plugin", () => {
			const headless = plugin({
				agent: {
					agents: plugin().agent!.agents,
					teams: [
						{
							id: "headless",
							name: "无头团队",
							members: [{ agent: "preset-agent/developer", responsibility: "Leads it." }],
						},
					],
				},
			} as Partial<InstalledPlugin>);
			const log = logger();

			const teams = buildTeams({
				plugins: [headless, provider()],
				logger: log,
				readResource,
				readBinaryResource,
			});

			// 队长是用户唯一的对话入口：让它落在别的插件上，那个插件一卸载团队就成了打不开的壳。
			expect(teams).toEqual([]);
			expect(log.warn).toHaveBeenCalled();
		});
	});
});
