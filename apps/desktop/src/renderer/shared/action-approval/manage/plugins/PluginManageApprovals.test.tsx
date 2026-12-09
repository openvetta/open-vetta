// @vitest-environment jsdom
/** Agent 请求重载/启停/卸载/热更新插件 → 舞台读出已安装插件的名字与状态 → 用户确认或改选后确认。 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let input: unknown;
let approved: unknown[] = [];

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../useActionApproval", () => ({
	useActionApproval: () => ({
		request: { approvalId: "1", permission: "plugins.write", input },
		responding: false,
		error: null,
		countdown: { formatted: "" },
		approve: (value?: unknown) => approved.push(value ?? "approved"),
		reject: () => undefined,
	}),
}));

const {
	PluginsDevWatchStopApproval,
	PluginsReloadApproval,
	PluginsSetEnabledApproval,
	PluginsUninstallApproval,
} = await import("./index");

const installed = {
	id: "vetta.git",
	name: "Git",
	version: "0.8.0",
	activeVersion: "0.8.1",
	enabled: true,
	source: "npm",
	author: "Vetta",
	devWatch: { projectDir: "/work/git-plugin", status: "running" },
};

beforeEach(() => {
	approved = [];
	(window as unknown as { vetta: unknown }).vetta = { plugins: { list: async () => [installed] } };
});
afterEach(cleanup);

describe("插件管理舞台", () => {
	it("重载：显示已安装插件的名字、正在运行的版本、ID 与状态", async () => {
		input = { operation: "reload", id: "vetta.git" };
		render(<PluginsReloadApproval />);
		expect(await screen.findByText("Git")).toBeTruthy();
		expect(screen.getByText("v0.8.1")).toBeTruthy();
		expect(screen.getByText("vetta.git")).toBeTruthy();
		expect(screen.getByText("manageApproval.plugins.stage.states.enabled")).toBeTruthy();
		await userEvent.click(screen.getByRole("button", { name: "manageApproval.plugins.ops.reload.confirm" }));
		expect(approved).toEqual(["approved"]);
	});

	it("插件已不在列表里时仍以 ID 作标题，能照常回答", async () => {
		input = { operation: "uninstall", id: "gone.plugin" };
		render(<PluginsUninstallApproval />);
		expect(screen.getByText("gone.plugin")).toBeTruthy();
		expect(screen.getByText("manageApproval.plugins.ops.uninstall.warning")).toBeTruthy();
		await userEvent.click(screen.getByRole("button", { name: "manageApproval.plugins.ops.uninstall.confirm" }));
		expect(approved).toEqual(["approved"]);
	});

	it("启停：用户把 agent 提议的「关闭」改成「开启」后，提交的是开启", async () => {
		input = { operation: "set-enabled", id: "vetta.git", enabled: false };
		render(<PluginsSetEnabledApproval />);
		expect(screen.getByRole("radio", { name: "manageApproval.off" }).getAttribute("aria-checked")).toBe("true");
		await userEvent.click(screen.getByRole("radio", { name: "manageApproval.on" }));
		await userEvent.click(screen.getByRole("button", { name: "manageApproval.toggleCopy.plugins.enableConfirm" }));
		expect(approved).toEqual([
			{ operation: "set-enabled", id: "vetta.git", enabled: true, approvalUi: "plugins.set-enabled" },
		]);
	});

	it("关闭热更新：请求里没有目录时，从正在运行的链接读出工程目录", async () => {
		input = { operation: "dev-watch-stop", id: "vetta.git" };
		render(<PluginsDevWatchStopApproval />);
		expect(await screen.findByText("/git-plugin")).toBeTruthy();
		expect(screen.getByText("/work")).toBeTruthy();
	});

	it("插件声明的 Iconify 图标没有样式时退回默认图标，不留空方块", async () => {
		(window as unknown as { vetta: unknown }).vetta = {
			plugins: { list: async () => [{ ...installed, iconUrl: "solar:widget-add-bold" }] },
		};
		input = { operation: "reload", id: "vetta.git" };
		render(<PluginsReloadApproval />);
		await screen.findByText("Git");
		expect(document.querySelector('[class*="solar--widget-add-bold"]')).toBeNull();
		expect(screen.queryByText("solar:widget-add-bold")).toBeNull();
		expect(document.querySelector('[class*="solar--widget-add-linear"]')).not.toBeNull();
	});

	it("读不懂的请求不能确认", () => {
		input = { operation: "reload" };
		render(<PluginsReloadApproval />);
		expect(
			screen.getByRole("button", { name: "manageApproval.plugins.ops.reload.confirm" }),
		).toHaveProperty("disabled", true);
	});
});
