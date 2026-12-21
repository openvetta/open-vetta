// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../shared/i18n/locales/zh/settings.json";
import { SwarmSettings } from "./SwarmSettings";

function lookup(key: string): string | undefined {
	let node: unknown = zh;
	for (const part of key.split(".")) {
		if (typeof node !== "object" || node === null) return undefined;
		node = (node as Record<string, unknown>)[part];
	}
	return typeof node === "string" ? node : undefined;
}

vi.mock("react-i18next", () => {
	// 与真实 react-i18next 一样返回稳定的 t，避免读取 effect 随每次渲染重跑。
	const t = (key: string, options?: { defaultValue?: string } & Record<string, unknown>) =>
		(lookup(key) ?? options?.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
			options?.[name] === undefined ? match : String(options[name]),
		);
	return { useTranslation: () => ({ t }) };
});
vi.mock("./recordSettingsUsage", () => ({ recordSettingsUsage: () => undefined }));
vi.mock("./useSettingsPageHeader", () => ({ useSettingsPageHeader: () => undefined }));

afterEach(cleanup);

/** 外部 config API 的内存替身：记下每次保存的补丁。 */
function installConfig(initial: { swarm?: boolean } = {}) {
	const saved: Record<string, unknown>[] = [];
	(window as unknown as { vetta: unknown }).vetta = {
		config: {
			get: async () => ({ experimental: { swarm: initial.swarm ?? false } }),
			set: async (patch: Record<string, unknown>) => {
				saved.push(patch);
			},
		},
	};
	return { saved };
}

describe("蜂巢模式设置页", () => {
	it("开关关闭时只有开关一行；打开后展示上限、花费暂停线、危险参数与沙箱可读路径，改动按字段保存", async () => {
		const { saved } = installConfig();
		render(<SwarmSettings />);

		const swarmSwitch = await screen.findByRole("switch", { name: "开启蜂巢模式" });
		await waitFor(() => expect(swarmSwitch.getAttribute("aria-checked")).toBe("false"));
		expect(screen.queryByText(/实验/)).toBeNull();
		expect(screen.queryByRole("textbox", { name: "同时工作上限" })).toBeNull();
		expect(screen.queryByText("危险参数")).toBeNull();
		expect(screen.queryByText("沙箱内可读")).toBeNull();

		await userEvent.click(swarmSwitch);
		expect(saved).toContainEqual({ experimental: { swarm: true } });

		const active = screen.getByRole("textbox", { name: "同时工作上限" }) as HTMLInputElement;
		expect(active.value).toBe("5");
		expect((screen.getByRole("textbox", { name: "单个蜂群工蜂总数" }) as HTMLInputElement).value).toBe("16");
		expect((screen.getByRole("spinbutton", { name: "花费暂停线" }) as HTMLInputElement).value).toBe("");
		expect(screen.getByText("--dangerously-skip-permissions")).toBeTruthy();
		expect(screen.getByText("--yolo")).toBeTruthy();

		await userEvent.click(screen.getAllByRole("button", { name: "增加" })[0] as HTMLElement);
		expect(saved).toContainEqual({ swarm: { maxActiveWorkers: 6 } });

		await userEvent.type(screen.getByRole("spinbutton", { name: "花费暂停线" }), "12.5{Enter}");
		expect(saved).toContainEqual({ swarm: { costPauseLimit: 12.5 } });

		await userEvent.type(screen.getByRole("textbox", { name: "追加参数，如 --force" }), "--force{Enter}");
		expect(saved).toContainEqual({
			swarm: { dangerousCommandFlags: ["--dangerously-skip-permissions", "--yolo", "--force"] },
		});
		await userEvent.click(screen.getByRole("button", { name: "删除 --force" }));
		expect(saved.at(-1)).toEqual({ swarm: { dangerousCommandFlags: ["--dangerously-skip-permissions", "--yolo"] } });
		expect(screen.queryByRole("button", { name: "删除 --yolo" })).toBeNull();

		await userEvent.type(screen.getByRole("textbox", { name: "沙箱内可读" }), "~/.config/tool{Enter}");
		expect(saved.at(-1)).toEqual({ swarm: { sandboxReadOnlyPaths: ["~/.config/tool"] } });
	});

	it("已打开时直接展示全部设置，关掉后收起", async () => {
		const { saved } = installConfig({ swarm: true });
		render(<SwarmSettings />);

		const swarmSwitch = await screen.findByRole("switch", { name: "开启蜂巢模式" });
		await waitFor(() => expect(swarmSwitch.getAttribute("aria-checked")).toBe("true"));
		expect(screen.getByRole("textbox", { name: "同时工作上限" })).toBeTruthy();

		await userEvent.click(swarmSwitch);
		expect(saved).toContainEqual({ experimental: { swarm: false } });
		expect(screen.queryByRole("textbox", { name: "同时工作上限" })).toBeNull();
	});
});
