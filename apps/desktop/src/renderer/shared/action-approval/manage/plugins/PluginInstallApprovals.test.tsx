// @vitest-environment jsdom
/** Agent 请求安装插件 → 舞台展示来源与包信息 → 用户可改地址后确认或拒绝。 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let input: unknown;
let approved: unknown[] = [];
let rejected = 0;

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../useActionApproval", () => ({
	useActionApproval: () => ({
		request: { approvalId: "1", permission: "plugins.write", input },
		responding: false,
		error: null,
		countdown: { formatted: "30s" },
		approve: (value: unknown) => approved.push(value),
		reject: () => {
			rejected += 1;
		},
	}),
}));

const { PluginsInstallFromUrlApproval } = await import("./PluginsInstallFromUrlApproval");
const { PluginsInstallFromPathApproval } = await import("./PluginsInstallFromPathApproval");

beforeEach(() => {
	approved = [];
	rejected = 0;
});
afterEach(cleanup);

const edit = async (label: string) => {
	await userEvent.click(screen.getByRole("button", { name: "manageApproval.plugins.stage.edit" }));
	return screen.getByLabelText(label);
};
const confirm = (key: string) => screen.getByRole("button", { name: `manageApproval.plugins.ops.${key}.confirm` });

describe("从 URL 安装插件的舞台", () => {
	beforeEach(() => {
		input = { operation: "install-from-url", url: "https://cdn.example.com/p/demo-1.0.0.vettapkg" };
	});

	it("以文件名做标题、拆出版本、主机做副标题，点笔改地址后提交改过的地址", async () => {
		render(<PluginsInstallFromUrlApproval />);
		expect(screen.getByRole("dialog")).toBeTruthy();
		expect(screen.getByText("demo")).toBeTruthy();
		expect(screen.getByText("v1.0.0")).toBeTruthy();
		expect(screen.getByText("cdn.example.com")).toBeTruthy();
		expect(screen.getByText("/demo-1.0.0.vettapkg")).toBeTruthy();

		const field = await edit("manageApproval.fields.url");
		await userEvent.clear(field);
		await userEvent.type(field, " https://mirror.example.org/other.vettapkg ");
		expect(screen.getByText("other")).toBeTruthy();
		await userEvent.click(confirm("install-from-url"));
		expect(approved).toEqual([
			{ operation: "install-from-url", url: "https://mirror.example.org/other.vettapkg", approvalUi: "plugins.install-from-url" },
		]);
	});

	it("地址清空后不能确认；拒绝按钮带倒计时并回绝请求", async () => {
		render(<PluginsInstallFromUrlApproval />);
		await userEvent.clear(await edit("manageApproval.fields.url"));
		expect(confirm("install-from-url")).toHaveProperty("disabled", true);
		await userEvent.click(screen.getByRole("button", { name: /^actionApproval\.reject.*30s$/ }));
		expect(rejected).toBe(1);
		expect(approved).toEqual([]);
	});

	it("点遮罩不会关掉舞台，免得请求悬着没人回答", async () => {
		render(<PluginsInstallFromUrlApproval />);
		await userEvent.keyboard("{Escape}");
		expect(screen.getByRole("dialog")).toBeTruthy();
		expect(rejected).toBe(0);
	});
});

describe("从本地或 npm 安装插件的舞台", () => {
	it("本地包：路径可改，确认时保留宿主校验字段", async () => {
		input = { operation: "install-from-path", path: "/dist/git-0.8.0.vettapkg", expectedSha256: "f".repeat(64) };
		render(<PluginsInstallFromPathApproval />);
		expect(screen.getByText("git")).toBeTruthy();
		expect(screen.getByText("v0.8.0")).toBeTruthy();
		expect(screen.getByText("manageApproval.plugins.stage.enable")).toBeTruthy();

		const field = await edit("manageApproval.fields.path");
		await userEvent.clear(field);
		await userEvent.type(field, "/dist/git-0.8.1.vettapkg");
		await userEvent.click(confirm("install-from-path"));
		expect(approved).toEqual([
			{
				operation: "install-from-path",
				path: "/dist/git-0.8.1.vettapkg",
				expectedSha256: "f".repeat(64),
				enable: true,
				approvalUi: "plugins.install-from-path",
			},
		]);
	});

	it("npm 包：显示包名、版本与插件 ID，不给改路径", async () => {
		input = {
			operation: "install-from-path",
			path: "/tmp/x.vettapkg",
			source: "npm",
			expectedSha256: "a".repeat(64),
			expectedId: "vetta.git",
			expectedVersion: "0.8.0",
			npm: { packageName: "@vetta-org/plugin-git", requestedSpec: "latest", resolvedVersion: "0.8.0" },
		};
		render(<PluginsInstallFromPathApproval />);
		expect(screen.getByText("@vetta-org/plugin-git")).toBeTruthy();
		expect(screen.getByText("v0.8.0")).toBeTruthy();
		expect(screen.getByText("vetta.git")).toBeTruthy();
		expect(screen.getByText("latest")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "manageApproval.plugins.stage.edit" })).toBeNull();
		await userEvent.click(confirm("install-from-npm"));
		expect(approved).toHaveLength(1);
	});
});
