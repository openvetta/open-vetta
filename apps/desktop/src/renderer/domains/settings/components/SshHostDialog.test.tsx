// @vitest-environment jsdom
import type { IdentityFileInspection, SshHostFormInput } from "@preload/api-types/ssh";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SshHostDialog } from "./SshHostDialog";
import { useSshHostsSettingsModel } from "./useSshHostsSettingsModel";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

const ssh = {
	listHosts: vi.fn(async () => [] as unknown[]),
	createHost: vi.fn(async (_input: SshHostFormInput) => ({})),
	updateHost: vi.fn(async () => ({})),
	removeHost: vi.fn(async () => {}),
	listConfigAliases: vi.fn(async () => [] as string[]),
	importFromConfig: vi.fn(async () => [] as unknown[]),
	testHost: vi.fn(async () => ({})),
	inspectIdentityFile: vi.fn(async (path: string): Promise<IdentityFileInspection> => ({ ok: true, resolvedPath: path })),
	onHostsChanged: vi.fn(() => () => {}),
	onHostStatusChanged: vi.fn(() => () => {}),
};
const dialog = { selectFile: vi.fn(async (_options?: unknown): Promise<string | null> => null) };

vi.stubGlobal("window", Object.assign(globalThis.window, { vetta: { ssh, dialog } }));

afterEach(cleanup);

const keyInput = () => document.querySelector<HTMLInputElement>('input[aria-label="sshFieldIdentityFile"]')!;
const hostInput = () => document.querySelector<HTMLInputElement>('input[aria-label="sshFieldHost"]')!;
const pickButton = () => screen.getByRole("button", { name: /sshIdentityFilePick/ }) as HTMLButtonElement;

/** 真实模型 + 真实对话框：只替换 window.vetta 这个进程边界。 */
async function renderHarness() {
	const store = createStore();
	const wrapper = ({ children }: PropsWithChildren): JSX.Element => <Provider store={store}>{children}</Provider>;
	const hook = renderHook(() => useSshHostsSettingsModel(), { wrapper });
	await waitFor(() => expect(hook.result.current.loading).toBe(false));

	const view = render(
		<Provider store={store}>
			<SshHostDialog model={hook.result.current} />
		</Provider>,
	);
	// 模型状态变了要显式重绘：hook 与对话框是两个独立的根。
	const sync = () =>
		view.rerender(
			<Provider store={store}>
				<SshHostDialog model={hook.result.current} />
			</Provider>,
		);
	return { result: hook.result, sync };
}

describe("SSH 主机对话框的私钥字段", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		dialog.selectFile.mockResolvedValue(null);
		ssh.listHosts.mockResolvedValue([]);
		ssh.inspectIdentityFile.mockImplementation(async (path: string) => ({ ok: true, resolvedPath: path }));
	});

	it("输入后失焦就地检查，入库保留原文而连接层展开到同一文件", async () => {
		const inspected: string[] = [];
		ssh.inspectIdentityFile.mockImplementationOnce(async (path: string) => {
			inspected.push(path);
			return { ok: true, resolvedPath: "/keys/id_ed25519" };
		});
		const created: SshHostFormInput[] = [];
		ssh.createHost.mockImplementationOnce(async (input: SshHostFormInput) => {
			created.push(input);
			return {};
		});
		const { result, sync } = await renderHarness();

		act(() => result.current.actions.startAdd());
		sync();
		expect(keyInput().value).toBe("");

		act(() => {
			fireEvent.change(keyInput(), { target: { value: "  '/keys/id_ed25519'  " } });
		});
		sync();
		// 输入框保留用户原话；归一化只发生在检查与保存。
		expect(keyInput().value).toBe("  '/keys/id_ed25519'  ");

		await act(async () => {
			fireEvent.blur(keyInput());
		});
		await waitFor(() => expect(result.current.identityFileFeedback?.text).toBe("sshIdentityFileOk"));
		sync();
		expect(document.querySelector('[role="status"]')?.textContent).toBe("sshIdentityFileOk");

		act(() => {
			fireEvent.change(hostInput(), { target: { value: "build-01" } });
		});
		await act(async () => {
			await result.current.actions.submit();
		});

		// 渲染层只 trim；引号与家目录由主进程检查与连接层共享的那份规则剥掉。
		expect(inspected).toEqual(["'/keys/id_ed25519'"]);
		expect(created).toEqual([
			{ label: "build-01", target: "build-01", identityFile: "'/keys/id_ed25519'" },
		]);
	});

	it("选择文件回填输入框并在状态区播报，不覆盖其他字段", async () => {
		const key = "/home/me/keys/my key 密钥";
		dialog.selectFile.mockResolvedValueOnce(key);
		const { result, sync } = await renderHarness();

		act(() => result.current.actions.startAdd());
		act(() => result.current.actions.setForm({ host: "build-01" }));
		sync();

		await act(async () => {
			fireEvent.click(pickButton());
		});
		await waitFor(() => expect(result.current.identityFileFeedback?.text).toBe("sshIdentityFileOk"));
		sync();

		expect(keyInput().value).toBe(key);
		expect(document.querySelector('[role="status"]')?.textContent).toBe("sshIdentityFileOk");
		expect(hostInput().value).toBe("build-01");
	});

	it("检查失败时输入框标记无效并关联错误文本；警告不标记无效", async () => {
		ssh.inspectIdentityFile.mockResolvedValueOnce({ ok: false, resolvedPath: "/keys/missing", error: "not-found" });
		const { result, sync } = await renderHarness();

		act(() => result.current.actions.startAdd());
		act(() => result.current.actions.setForm({ identityFile: "/keys/missing" }));
		await act(async () => {
			await result.current.actions.inspectIdentityFile();
		});
		await waitFor(() => expect(result.current.identityFileFeedback?.tone).toBe("error"));
		sync();

		const alert = document.querySelector('[role="alert"]');
		expect(keyInput().getAttribute("aria-invalid")).toBe("true");
		expect(keyInput().getAttribute("aria-describedby")).toBe(alert?.id);
		expect(alert?.textContent).toBe("sshIdentityFileErrorNotFound");

		ssh.inspectIdentityFile.mockResolvedValueOnce({
			ok: true,
			resolvedPath: "/keys/id_rsa",
			warning: "permissions-too-open",
		});
		act(() => result.current.actions.setForm({ identityFile: "/keys/id_rsa" }));
		await act(async () => {
			await result.current.actions.inspectIdentityFile();
		});
		await waitFor(() => expect(result.current.identityFileFeedback?.tone).toBe("warning"));
		sync();

		expect(keyInput().getAttribute("aria-invalid")).toBeNull();
		expect(document.querySelector('[role="status"]')?.textContent).toBe("sshIdentityFileWarningPermissions");
	});

	it("选择框打开期间按钮禁用，关闭后才允许再次选择", async () => {
		let resolvePick: ((value: string | null) => void) | undefined;
		let opened = 0;
		dialog.selectFile.mockImplementationOnce(
			() =>
				new Promise<string | null>((resolve) => {
					opened += 1;
					resolvePick = resolve;
				}),
		);
		const { result, sync } = await renderHarness();

		act(() => result.current.actions.startAdd());
		sync();

		act(() => {
			fireEvent.click(pickButton());
		});
		await waitFor(() => expect(result.current.identityFilePicking).toBe(true));
		sync();
		expect(pickButton().disabled).toBe(true);

		await act(async () => {
			resolvePick?.("/keys/chosen");
		});
		await waitFor(() => expect(result.current.identityFilePicking).toBe(false));
		sync();

		expect(opened).toBe(1);
		expect(keyInput().value).toBe("/keys/chosen");
		expect(pickButton().disabled).toBe(false);
	});
});
