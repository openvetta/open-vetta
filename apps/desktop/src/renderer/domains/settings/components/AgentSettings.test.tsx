// @vitest-environment jsdom
import type { DesktopRuntimeConfigurationCatalog } from "@preload/api";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { RuntimeConfigurationJsonObject } from "@vetta/runtime-core/configuration";
import { afterEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../shared/i18n/locales/zh/settings.json";
import { AgentSettings } from "./AgentSettings";

function lookup(key: string): string | undefined {
	let node: unknown = zh;
	for (const part of key.split(".")) {
		if (typeof node !== "object" || node === null) return undefined;
		node = (node as Record<string, unknown>)[part];
	}
	return typeof node === "string" ? node : undefined;
}

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, options?: { defaultValue?: string } & Record<string, unknown>) =>
			(lookup(key) ?? options?.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
				options?.[name] === undefined ? match : String(options[name]),
			),
	}),
}));
vi.mock("./recordSettingsUsage", () => ({ recordSettingsUsage: vi.fn() }));
vi.mock("./useSettingsPageHeader", () => ({ useSettingsPageHeader: vi.fn() }));
vi.mock("./ImageGenerationSettingsSection", () => ({ ImageGenerationSettingsSection: () => null }));
vi.mock("./useImageGenerationSettingsModel", () => ({ useImageGenerationSettingsModel: () => ({}) }));
vi.mock("./SessionAssistanceModelRow", () => ({
	SessionAssistanceModelRow: ({ task }: { task: string }) => <div data-testid={`session-assistance-${task}`} />,
}));
vi.mock("./useSessionAssistanceSettingsModel", () => ({ useSessionAssistanceSettingsModel: () => ({}) }));

afterEach(cleanup);

function buildCatalog(overrides?: {
	codemode?: string;
	loadOnDemand?: boolean;
}): DesktopRuntimeConfigurationCatalog {
	return {
		snapshotId: "snapshot-agent",
		definitionVersion: 1,
		entries: [
			{
				configurationId: "coding.experimental",
				definitionRevisionId: "def-codemode",
				definitionSourceId: "desktop-builtins",
				schemaVersion: 1,
				apply: "next-turn",
				descriptor: {
					title: "Codemode",
					schema: {
						type: "object",
						properties: { codemode: { type: "enum", enum: ["off", "auto", "prefer"] } },
					},
					presentation: { group: "enhancements", order: ["codemode"] },
				},
				defaultValue: { codemode: "prefer" },
				value: { codemode: overrides?.codemode ?? "auto" },
				redactedPaths: [],
				appliedLayerIds: [],
				diagnostics: [],
				consumers: [{ kind: "runtime", id: "codemode", support: "native" }],
			},
			{
				configurationId: "coding.tools",
				definitionRevisionId: "def-tools",
				definitionSourceId: "desktop-builtins",
				schemaVersion: 1,
				apply: "next-turn",
				descriptor: {
					title: "Tool loading",
					schema: {
						type: "object",
						properties: { loadOnDemand: { type: "boolean" } },
					},
					presentation: { group: "tools", order: ["loadOnDemand"] },
				},
				defaultValue: { loadOnDemand: true },
				value: { loadOnDemand: overrides?.loadOnDemand ?? true },
				redactedPaths: [],
				appliedLayerIds: [],
				diagnostics: [],
				consumers: [{ kind: "runtime", id: "tool-disclosure", support: "native" }],
			},
			{
				configurationId: "coding.compaction",
				definitionRevisionId: "def-compaction",
				definitionSourceId: "desktop-builtins",
				schemaVersion: 1,
				apply: "next-turn",
				descriptor: {
					title: "Context compaction",
					schema: {
						type: "object",
						properties: { enabled: { type: "boolean" } },
					},
				},
				defaultValue: { enabled: true },
				value: { enabled: true },
				redactedPaths: [],
				appliedLayerIds: [],
				diagnostics: [],
				consumers: [{ kind: "runtime", id: "context-compaction", support: "native" }],
			},
		],
	};
}

function installBridge(initial?: { codemode?: string; loadOnDemand?: boolean; swarm?: boolean }) {
	let state = { codemode: initial?.codemode ?? "auto", loadOnDemand: initial?.loadOnDemand ?? true };
	const savedRuntime: Array<[string, RuntimeConfigurationJsonObject]> = [];
	const savedConfig: Record<string, unknown>[] = [];
	(window as unknown as { vetta: unknown }).vetta = {
		session: {
			getPersonas: vi.fn(async () => [{ id: "default", label: "默认", description: "" }]),
			getPersonalization: vi.fn(async () => ({ personaId: "default", customPrompt: "" })),
			setPersonalization: vi.fn(async () => undefined),
		},
		config: {
			get: vi.fn(async () => ({
				experimental: { vettaCli: true, promptPrediction: false, agentSkills: true, swarm: initial?.swarm ?? false },
				inputMcpReferences: false,
			})),
			set: vi.fn(async (patch: Record<string, unknown>) => {
				savedConfig.push(patch);
			}),
		},
		runtimeConfiguration: {
			list: vi.fn(async () => buildCatalog(state)),
			set: vi.fn(async (id: string, patch: RuntimeConfigurationJsonObject) => {
				savedRuntime.push([id, patch]);
				if (id === "coding.experimental" && typeof patch.codemode === "string") {
					state = { ...state, codemode: patch.codemode };
				}
				if (id === "coding.tools" && typeof patch.loadOnDemand === "boolean") {
					state = { ...state, loadOnDemand: patch.loadOnDemand };
				}
				return buildCatalog(state);
			}),
			onChanged: vi.fn(() => () => undefined),
		},
		plugins: { onOcrProvidersChanged: vi.fn(() => () => undefined) },
	};
	return { savedRuntime, savedConfig };
}

describe("Agent 设置页", () => {
	it("最上方是「功能增强」分组，集中展示 Codemode、工具加载、输入预测、引用 MCP 与通用 Agent Skill，不展示 Vetta 应用操作", async () => {
		const { savedRuntime, savedConfig } = installBridge({ codemode: "auto", loadOnDemand: true });
		render(<AgentSettings />);

		const codemodeTrigger = await screen.findByRole("button", { name: "Codemode: 按需" });
		const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
		expect(headings[0]).toBe("功能增强");
		expect(headings[1]).toBe("个性化");
		expect(headings).toContain("上下文压缩");
		expect(headings).not.toContain("扩展功能");
		expect(headings).not.toContain("工具加载");
		expect(screen.queryByText("Vetta 应用操作")).toBeNull();

		const enhancementsSection = document.querySelector<HTMLElement>(
			'[data-setting-section-highlight-target="agent-enhancements"]',
		);
		expect(enhancementsSection).toBeTruthy();
		const withinEnhancements = within(enhancementsSection as HTMLElement);
		expect(withinEnhancements.getByText("Codemode")).toBeTruthy();
		expect(withinEnhancements.getByRole("switch", { name: "按需加载工具" })).toBeTruthy();
		expect(withinEnhancements.getByRole("switch", { name: "输入预测" })).toBeTruthy();
		expect(withinEnhancements.getByTestId("session-assistance-promptPrediction")).toBeTruthy();
		expect(withinEnhancements.getByRole("switch", { name: "在输入框中引用 MCP" })).toBeTruthy();
		expect(withinEnhancements.getByRole("switch", { name: "适配通用 Agent Skill" })).toBeTruthy();

		// 点开 Codemode 档位舞台：不再显示实验性徽标与实验性代价说明，选择新档位立即保存。
		await userEvent.click(codemodeTrigger);
		const stage = screen.getByRole("dialog");
		expect(within(stage).queryByText("实验功能")).toBeNull();
		expect(within(stage).queryByText(/实验性功能/)).toBeNull();
		await userEvent.click(within(stage).getByRole("radio", { name: /优先/ }));
		await waitFor(() => expect(savedRuntime).toContainEqual(["coding.experimental", { codemode: "prefer" }]));
		await userEvent.click(within(stage).getByRole("button", { name: "关闭" }));

		// 关闭按需加载工具与通用 Agent Skill。
		await userEvent.click(withinEnhancements.getByRole("switch", { name: "按需加载工具" }));
		await waitFor(() => expect(savedRuntime).toContainEqual(["coding.tools", { loadOnDemand: false }]));

		await userEvent.click(withinEnhancements.getByRole("switch", { name: "适配通用 Agent Skill" }));
		expect(savedConfig).toContainEqual({ experimental: { agentSkills: false } });
	});

	it("Swarm 开关缺省关闭、上限收起；打开后展示上限、花费暂停线与危险参数，改动按字段保存", async () => {
		const { savedConfig } = installBridge();
		render(<AgentSettings />);

		const swarmSwitch = await screen.findByRole("switch", { name: "Vetta Swarm（实验）" });
		await waitFor(() => expect(swarmSwitch.getAttribute("aria-checked")).toBe("false"));
		expect(screen.queryByRole("textbox", { name: "同时工作上限" })).toBeNull();

		await userEvent.click(swarmSwitch);
		expect(savedConfig).toContainEqual({ experimental: { swarm: true } });

		const active = screen.getByRole("textbox", { name: "同时工作上限" }) as HTMLInputElement;
		expect(active.value).toBe("5");
		expect((screen.getByRole("textbox", { name: "单个蜂群工蜂总数" }) as HTMLInputElement).value).toBe("16");
		expect((screen.getByRole("spinbutton", { name: "花费暂停线" }) as HTMLInputElement).value).toBe("");
		expect(screen.getByText("--dangerously-skip-permissions")).toBeTruthy();
		expect(screen.getByText("--yolo")).toBeTruthy();

		await userEvent.click(screen.getAllByRole("button", { name: "增加" })[0] as HTMLElement);
		expect(savedConfig).toContainEqual({ swarm: { maxActiveWorkers: 6 } });

		await userEvent.type(screen.getByRole("spinbutton", { name: "花费暂停线" }), "12.5{Enter}");
		expect(savedConfig).toContainEqual({ swarm: { costPauseLimit: 12.5 } });

		await userEvent.type(screen.getByRole("textbox", { name: "追加参数，如 --force" }), "--force{Enter}");
		expect(savedConfig).toContainEqual({
			swarm: { dangerousCommandFlags: ["--dangerously-skip-permissions", "--yolo", "--force"] },
		});
		await userEvent.click(screen.getByRole("button", { name: "删除 --force" }));
		expect(savedConfig.at(-1)).toEqual({
			swarm: { dangerousCommandFlags: ["--dangerously-skip-permissions", "--yolo"] },
		});
		expect(screen.queryByRole("button", { name: "删除 --yolo" })).toBeNull();
	});
});
