// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { RuntimeConfigurationJsonObject } from "@vetta/runtime-core/configuration";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DesktopRuntimeConfigurationCatalog } from "@preload/api";
import zh from "../../../../shared/i18n/locales/zh/settings.json";
import { ExperimentalSettings } from "./ExperimentalSettings";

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
		t: (key: string, options?: { defaultValue?: string }) => lookup(key) ?? options?.defaultValue ?? key,
	}),
}));
vi.mock("./recordSettingsUsage", () => ({ recordSettingsUsage: vi.fn() }));
vi.mock("./useSettingsPageHeader", () => ({ useSettingsPageHeader: vi.fn() }));

afterEach(cleanup);

function catalog(value: RuntimeConfigurationJsonObject): DesktopRuntimeConfigurationCatalog {
	return {
		snapshotId: "snapshot-experimental",
		definitionVersion: 1,
		entries: [
			{
				configurationId: "coding.experimental",
				definitionRevisionId: "definition-experimental",
				definitionSourceId: "desktop-builtins",
				schemaVersion: 1,
				apply: "next-turn",
				descriptor: {
					title: "Experimental features",
					schema: {
						type: "object",
						properties: { codemode: { type: "enum", enum: ["off", "auto", "prefer"] } },
					},
					presentation: { group: "experimental", order: ["codemode"] },
				},
				defaultValue: { codemode: "off" },
				value,
				redactedPaths: [],
				appliedLayerIds: [],
				diagnostics: [],
				consumers: [{ kind: "runtime", id: "codemode", support: "native" }],
			},
		],
	};
}

function installBridge(initial: RuntimeConfigurationJsonObject) {
	const saved: Array<[string, RuntimeConfigurationJsonObject]> = [];
	(window as unknown as { vetta: unknown }).vetta = {
		runtimeConfiguration: {
			list: vi.fn(async () => catalog(initial)),
			set: async (id: string, patch: RuntimeConfigurationJsonObject) => {
				saved.push([id, patch]);
				return catalog(patch);
			},
			onChanged: vi.fn(() => () => undefined),
		},
		plugins: { onOcrProvidersChanged: vi.fn(() => () => undefined) },
	};
	return saved;
}

describe("实验性功能页的 Codemode 分区", () => {
	it("讲清 Codemode 是什么、好处与代价，并列出三个档位，当前档位处于选中", async () => {
		installBridge({ codemode: "auto" });
		render(<ExperimentalSettings />);

		const group = await screen.findByRole("radiogroup", { name: "Codemode 档位" });
		const radios = within(group).getAllByRole("radio");
		expect(radios.map((radio) => radio.textContent)).toEqual([
			expect.stringContaining("关闭"),
			expect.stringContaining("按需"),
			expect.stringContaining("优先"),
		]);
		expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
		expect(screen.getByText(/只有脚本的返回结果会回到对话里/)).toBeTruthy();
		expect(screen.getByText("好处")).toBeTruthy();
		expect(screen.getByText("代价")).toBeTruthy();
		expect(screen.getByText(/下一轮开始生效/)).toBeTruthy();
	});

	it("选择档位后保存并显示为选中，Codemode 不会再被通用分区渲染一遍", async () => {
		const saved = installBridge({ codemode: "off" });
		render(<ExperimentalSettings />);

		await userEvent.click(await screen.findByRole("radio", { name: /优先/ }));

		await waitFor(() => expect(saved).toEqual([["coding.experimental", { codemode: "prefer" }]]));
		expect(screen.getByRole("radio", { name: /优先/ }).getAttribute("aria-checked")).toBe("true");
		expect(screen.getByRole("radio", { name: /关闭/ }).getAttribute("aria-checked")).toBe("false");
		expect(screen.queryByRole("combobox")).toBeNull();
		expect(screen.getAllByText("Codemode")).toHaveLength(1);
	});
});
