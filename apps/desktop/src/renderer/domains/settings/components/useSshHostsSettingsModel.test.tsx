// @vitest-environment jsdom
import type { IdentityFileInspection, SshHostFormInput } from "@preload/api-types/ssh";
import { buildSshArgv, resolveIdentityPath } from "@vetta/ssh-transport";
import { confirmDialogAtom } from "@shared/store/atoms";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { classifyProbe, composeTarget, splitTarget, useSshHostsSettingsModel } from "./useSshHostsSettingsModel";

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

const dialog = {
	selectFile: vi.fn(async (_options?: unknown): Promise<string | null> => null),
};

vi.stubGlobal("window", Object.assign(globalThis.window, { vetta: { ssh, dialog } }));

const host = { id: "h1", label: "构建机", target: "build-01", source: "manual" as const, status: "disconnected" as const };

function renderModel(store = createStore()) {
	const wrapper = ({ children }: PropsWithChildren): JSX.Element => <Provider store={store}>{children}</Provider>;
	return { store, ...renderHook(() => useSshHostsSettingsModel(), { wrapper }) };
}

describe("SSH 主机设置", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		ssh.listHosts.mockResolvedValue([]);
	});

	it("新增 WSL 主机：只传发行版名，不带任何 ssh 字段", async () => {
		const created: unknown[] = [];
		ssh.createHost.mockImplementationOnce(async (input: unknown) => {
			created.push(input);
			return {};
		});
		const { result } = renderModel();
		await waitFor(() => expect(result.current.loading).toBe(false));

		act(() => result.current.actions.startAdd());
		act(() =>
			result.current.actions.setForm({
				kind: "wsl",
				distro: "Ubuntu-22.04",
				// 用户在 WSL 表单里残留在别的字段上的值不该被带出去。
				host: "ignored",
				port: "2222",
				username: "root",
				authMethod: "password",
				password: "s3cret",
			}),
		);
		await act(async () => {
			await result.current.actions.submit();
		});

		expect(created).toEqual([{ kind: "wsl", target: "Ubuntu-22.04", label: "Ubuntu-22.04" }]);
	});

	it("编辑 WSL 主机时发行版名回到表单里", async () => {
		ssh.listHosts.mockResolvedValue([
			{ id: "w1", kind: "wsl", label: "WSL：Ubuntu", target: "Ubuntu", source: "manual", status: "disconnected" },
		]);
		const { result } = renderModel();
		await waitFor(() => expect(result.current.hosts).toHaveLength(1));

		act(() => result.current.actions.startEdit(result.current.hosts[0]));

		expect(result.current.form.kind).toBe("wsl");
		expect(result.current.form.distro).toBe("Ubuntu");
		expect(result.current.form.host).toBe("");
	});

	it("新增主机：填目标即可保存，名称留空时沿用目标", async () => {
		const { result } = renderModel();
		await waitFor(() => expect(result.current.loading).toBe(false));

		act(() => result.current.actions.startAdd());
		act(() => result.current.actions.setForm({ host: "build-01" }));
		await act(async () => {
			await result.current.actions.submit();
		});

		expect(ssh.createHost).toHaveBeenCalledWith({ label: "build-01", target: "build-01" });
		// 保存成功后表单收起。
		expect(result.current.editingId).toBeNull();
	});

	it("密码登录：口令随提交传出，不带私钥路径", async () => {
		const { result } = renderModel();
		await waitFor(() => expect(result.current.loading).toBe(false));

		act(() => result.current.actions.startAdd());
		act(() =>
			result.current.actions.setForm({ host: "box", username: "root", authMethod: "password", password: "s3cret", identityFile: "~/k" }),
		);
		await act(async () => {
			await result.current.actions.submit();
		});

		expect(ssh.createHost).toHaveBeenCalledWith({
			label: "root@box",
			target: "root@box",
			authMethod: "password",
			password: "s3cret",
		});
	});

	it("保存失败时表单保持打开并保留已填内容，错误就地显示", async () => {
		// 让用户在原地改，而不是把输入清掉让他重填一遍。
		ssh.createHost.mockRejectedValueOnce(new Error("An SSH host for \"build-01\" already exists."));
		const { result } = renderModel();
		await waitFor(() => expect(result.current.loading).toBe(false));

		act(() => result.current.actions.startAdd());
		act(() => result.current.actions.setForm({ host: "build-01", label: "我的构建机" }));
		await act(async () => {
			await result.current.actions.submit();
		});

		expect(result.current.editingId).toBe("new");
		expect(result.current.form.label).toBe("我的构建机");
		expect(result.current.formError).toContain("already exists");
	});

	it("用户重新输入时清掉上一次的错误", async () => {
		ssh.createHost.mockRejectedValueOnce(new Error("boom"));
		const { result } = renderModel();
		await waitFor(() => expect(result.current.loading).toBe(false));

		act(() => result.current.actions.startAdd());
		act(() => result.current.actions.setForm({ host: "x" }));
		await act(async () => {
			await result.current.actions.submit();
		});
		expect(result.current.formError).not.toBeNull();

		act(() => result.current.actions.setForm({ host: "y" }));
		expect(result.current.formError).toBeNull();
	});

	describe("私钥文件选择", () => {
		beforeEach(() => {
			dialog.selectFile.mockResolvedValue(null);
			ssh.inspectIdentityFile.mockImplementation(async (path: string) => ({ ok: true, resolvedPath: path }));
		});

		it("点选择文件回填选中路径，带私钥过滤与初始目录，并立刻检查", async () => {
			const key = "/home/me/keys/my key 密钥";
			const selectCalls: unknown[] = [];
			dialog.selectFile.mockImplementationOnce(async (options?: unknown) => {
				selectCalls.push(options);
				return key;
			});
			const inspected: string[] = [];
			ssh.inspectIdentityFile.mockImplementationOnce(async (path: string) => {
				inspected.push(path);
				return { ok: true, resolvedPath: key };
			});
			const created: SshHostFormInput[] = [];
			ssh.createHost.mockImplementationOnce(async (input: SshHostFormInput) => {
				created.push(input);
				return {};
			});
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			act(() => result.current.actions.setForm({ host: "build-01", identityFile: "~/old" }));
			await act(async () => {
				await result.current.actions.pickIdentityFile();
			});

			expect(selectCalls).toEqual([
				{
					title: "sshIdentityFileDialogTitle",
					defaultPath: "~/old",
					filters: [
						{ name: "sshIdentityFileFilterPrivateKey", extensions: ["pem", "key", "ppk"] },
						{ name: "sshIdentityFileFilterAll", extensions: ["*"] },
					],
				},
			]);
			expect(result.current.form.identityFile).toBe(key);
			expect(inspected).toEqual([key]);
			expect(result.current.identityFileFeedback).toEqual({ tone: "muted", text: "sshIdentityFileOk" });
			expect(result.current.identityFilePicking).toBe(false);

			await act(async () => {
				await result.current.actions.submit();
			});
			expect(created).toEqual([
				{
					label: "build-01",
					target: "build-01",
					identityFile: key,
				},
			]);
		});

		it("取消选择时保留已手输的路径，不发检查也不丢错误提示", async () => {
			let selectCount = 0;
			dialog.selectFile.mockImplementationOnce(async () => {
				selectCount += 1;
				return null;
			});
			const inspected: string[] = [];
			ssh.inspectIdentityFile.mockImplementation(async (path: string) => {
				inspected.push(path);
				return { ok: true, resolvedPath: path };
			});
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			act(() => result.current.actions.setForm({ host: "build-01", identityFile: "~/.ssh/id_rsa" }));
			await act(async () => {
				await result.current.actions.pickIdentityFile();
			});

			expect(selectCount).toBe(1);
			expect(result.current.form.identityFile).toBe("~/.ssh/id_rsa");
			expect(inspected).toEqual([]);
			expect(result.current.identityFileFeedback).toBeNull();
		});

		it("失焦按当前路径检查；权限过宽只提示警告，不阻止保存", async () => {
			const key = "C:\\Users\\me\\.ssh\\id_ed25519";
			const inspected: string[] = [];
			ssh.inspectIdentityFile.mockImplementationOnce(async (path: string) => {
				inspected.push(path);
				return { ok: true, resolvedPath: key, warning: "permissions-too-open" };
			});
			const created: SshHostFormInput[] = [];
			ssh.createHost.mockImplementationOnce(async (input: SshHostFormInput) => {
				created.push(input);
				return {};
			});
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			act(() => result.current.actions.setForm({ host: "build-01", identityFile: key }));
			await act(async () => {
				await result.current.actions.inspectIdentityFile();
			});

			expect(inspected).toEqual([key]);
			expect(result.current.identityFileFeedback).toEqual({
				tone: "warning",
				text: "sshIdentityFileWarningPermissions",
			});

			await act(async () => {
				await result.current.actions.submit();
			});
			expect(created).toEqual([expect.objectContaining({ identityFile: key })]);
		});

		it.each([
			["not-found", "sshIdentityFileErrorNotFound"],
			["not-a-file", "sshIdentityFileErrorNotAFile"],
			["unreadable", "sshIdentityFileErrorUnreadable"],
			["invalid", "sshIdentityFileErrorInvalid"],
		] as const)("不可用（%s）时就地显示错误且不覆盖输入", async (error, expectedText) => {
			ssh.inspectIdentityFile.mockResolvedValueOnce({ ok: false, resolvedPath: "/keys/missing", error });
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			act(() => result.current.actions.setForm({ host: "build-01", identityFile: "/keys/missing" }));
			await act(async () => {
				await result.current.actions.inspectIdentityFile();
			});

			expect(result.current.form.identityFile).toBe("/keys/missing");
			expect(result.current.identityFileFeedback).toEqual({ tone: "error", text: expectedText });
		});

		it("空路径失焦回到未检查状态，不询问主进程", async () => {
			const inspected: string[] = [];
			ssh.inspectIdentityFile.mockImplementation(async (path: string) => {
				inspected.push(path);
				return { ok: true, resolvedPath: path };
			});
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			await act(async () => {
				await result.current.actions.inspectIdentityFile();
			});

			expect(inspected).toEqual([]);
			expect(result.current.identityFileFeedback).toBeNull();
		});

		it("连续检查只采纳最后一次结果，旧响应晚到不覆盖新状态", async () => {
			const pending: Array<(value: IdentityFileInspection) => void> = [];
			ssh.inspectIdentityFile.mockImplementation(
				() => new Promise<IdentityFileInspection>((resolve) => pending.push(resolve)),
			);
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			act(() => result.current.actions.setForm({ host: "build-01", identityFile: "/keys/old" }));
			let first: Promise<void>;
			let second: Promise<void>;
			act(() => {
				first = result.current.actions.inspectIdentityFile();
			});
			act(() => result.current.actions.setForm({ identityFile: "/keys/new" }));
			act(() => {
				second = result.current.actions.inspectIdentityFile();
			});

			await waitFor(() => expect(pending).toHaveLength(2));
			await act(async () => {
				pending[1]({ ok: true, resolvedPath: "/keys/new" });
				await second;
			});
			await act(async () => {
				pending[0]({ ok: false, resolvedPath: "/keys/old", error: "not-found" });
				await first;
			});

			expect(result.current.identityFileFeedback).toEqual({ tone: "muted", text: "sshIdentityFileOk" });
		});

		it("选择框自身失败时保留手输路径并在表单上显示错误", async () => {
			dialog.selectFile.mockRejectedValueOnce(new Error("dialog unavailable"));
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			act(() => result.current.actions.setForm({ host: "build-01", identityFile: "~/keys/manual" }));
			await act(async () => {
				await result.current.actions.pickIdentityFile();
			});

			expect(result.current.form.identityFile).toBe("~/keys/manual");
			expect(result.current.formError).toContain("dialog unavailable");
			expect(result.current.identityFilePicking).toBe(false);
		});

		it("输入变更会作废旧检查结果，慢到的旧响应不再贴在错误的值旁边", async () => {
			const pending: Array<(value: IdentityFileInspection) => void> = [];
			ssh.inspectIdentityFile.mockImplementation(
				() => new Promise<IdentityFileInspection>((resolve) => pending.push(resolve)),
			);
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			act(() => result.current.actions.setForm({ host: "build-01", identityFile: "/keys/old" }));
			let pendingCheck: Promise<void>;
			act(() => {
				pendingCheck = result.current.actions.inspectIdentityFile();
			});
			await waitFor(() => expect(pending).toHaveLength(1));

			// 用户继续输入，没有触发新的检查。
			act(() => result.current.actions.setForm({ identityFile: "/keys/new" }));
			expect(result.current.identityFileFeedback).toBeNull();

			await act(async () => {
				pending[0]({ ok: false, resolvedPath: "/keys/old", error: "not-found" });
				await pendingCheck;
			});
			expect(result.current.identityFileFeedback).toBeNull();
		});

		it("已完成的结果在被清空或改写后也立刻消失", async () => {
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			act(() => result.current.actions.setForm({ host: "build-01", identityFile: "/keys/ok" }));
			await act(async () => {
				await result.current.actions.inspectIdentityFile();
			});
			expect(result.current.identityFileFeedback?.tone).toBe("muted");

			act(() => result.current.actions.setForm({ identityFile: "" }));
			expect(result.current.identityFileFeedback).toBeNull();
		});

		it("选择框开着时取消编辑并切到另一台主机，旧结果不落进新表单", async () => {
			let resolvePick: ((value: string | null) => void) | undefined;
			dialog.selectFile.mockImplementationOnce(() => new Promise<string | null>((resolve) => (resolvePick = resolve)));
			ssh.listHosts.mockResolvedValue([
				{ id: "h1", label: "A", target: "a", source: "manual", status: "disconnected" },
				{ id: "h2", label: "B", target: "b", source: "manual", status: "disconnected" },
			]);
			const { result } = renderModel();
			await waitFor(() => expect(result.current.hosts).toHaveLength(2));

			act(() => result.current.actions.startEdit(result.current.hosts[0]));
			act(() => result.current.actions.setForm({ identityFile: "~/a-key" }));
			let picking: Promise<void>;
			act(() => {
				picking = result.current.actions.pickIdentityFile();
			});
			await waitFor(() => expect(result.current.identityFilePicking).toBe(true));

			// 选择框还开着，用户取消 A 的编辑并打开 B。
			act(() => result.current.actions.cancelEdit());
			act(() => result.current.actions.startEdit(result.current.hosts[1]));

			await act(async () => {
				resolvePick?.("/keys/a-only");
				await picking;
			});

			expect(result.current.editingId).toBe("h2");
			expect(result.current.form.identityFile).toBe("");
			expect(result.current.formError).toBeNull();
		});

		it("选择框开着时保存成功再编辑另一台主机，旧结果不落进新表单", async () => {
			let resolvePick: ((value: string | null) => void) | undefined;
			dialog.selectFile.mockImplementationOnce(() => new Promise<string | null>((resolve) => (resolvePick = resolve)));
			ssh.listHosts.mockResolvedValue([
				{ id: "h1", label: "A", target: "a", source: "manual", status: "disconnected" },
				{ id: "h2", label: "B", target: "b", source: "manual", status: "disconnected" },
			]);
			const { result } = renderModel();
			await waitFor(() => expect(result.current.hosts).toHaveLength(2));

			act(() => result.current.actions.startEdit(result.current.hosts[0]));
			act(() => result.current.actions.setForm({ identityFile: "~/a-key" }));
			let picking: Promise<void>;
			act(() => {
				picking = result.current.actions.pickIdentityFile();
			});
			await waitFor(() => expect(result.current.identityFilePicking).toBe(true));

			// 选择框还开着，A 先保存成功（表单关闭），再打开 B。
			await act(async () => {
				await result.current.actions.submit();
			});
			expect(result.current.editingId).toBeNull();
			act(() => result.current.actions.startEdit(result.current.hosts[1]));

			await act(async () => {
				resolvePick?.("/keys/a-only");
				await picking;
			});

			expect(result.current.editingId).toBe("h2");
			expect(result.current.form.identityFile).toBe("");
		});

		it("检查、保存与 ssh -i 指向同一个文件：引号与家目录只有一份规则", async () => {
			const raw = `  "%USERPROFILE%\\keys\\id_ed25519"  `;
			const resolvedPath = resolveIdentityPath(raw);
			const inspection = { ok: true, resolvedPath };
			const created: SshHostFormInput[] = [];
			ssh.createHost.mockImplementationOnce(async (input: SshHostFormInput) => {
				created.push(input);
				return {};
			});
			ssh.inspectIdentityFile.mockResolvedValueOnce(inspection);
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			act(() => result.current.actions.setForm({ host: "build-01", identityFile: raw }));
			await act(async () => {
				await result.current.actions.inspectIdentityFile();
			});
			expect(result.current.identityFileFeedback?.text).toBe("sshIdentityFileOk");

			await act(async () => {
				await result.current.actions.submit();
			});

			// 入库保留用户原文（只 trim），旧配置里的写法由连接层统一展开。
			expect(created).toEqual([expect.objectContaining({ identityFile: raw.trim() })]);
			const argv = buildSshArgv({ ...created[0], id: "h1", source: "manual" }, { requestTty: false });
			expect(argv[argv.indexOf("-i") + 1]).toBe(inspection.resolvedPath);
		});

		it("选择框打开期间重复点击不再弹框", async () => {
			let selectCount = 0;
			let resolvePick: ((value: string | null) => void) | undefined;
			dialog.selectFile.mockImplementationOnce(
				() =>
					new Promise<string | null>((resolve) => {
						selectCount += 1;
						resolvePick = resolve;
					}),
			);
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			let firstPick: Promise<void> | undefined;
			act(() => {
				firstPick = result.current.actions.pickIdentityFile();
			});
			await waitFor(() => expect(result.current.identityFilePicking).toBe(true));
			await act(async () => {
				await result.current.actions.pickIdentityFile();
			});
			expect(selectCount).toBe(1);

			await act(async () => {
				resolvePick?.("/keys/chosen");
				await firstPick;
			});
			expect(result.current.form.identityFile).toBe("/keys/chosen");
			expect(result.current.identityFilePicking).toBe(false);
		});

		it("选择框关闭后立即释放按钮禁用态，不等待异步路径检查返回", async () => {
			dialog.selectFile.mockResolvedValueOnce("/keys/slow-fs");
			let resolveInspect: ((value: IdentityFileInspection) => void) | undefined;
			ssh.inspectIdentityFile.mockImplementationOnce(
				() => new Promise<IdentityFileInspection>((resolve) => (resolveInspect = resolve)),
			);
			const { result } = renderModel();
			await waitFor(() => expect(result.current.loading).toBe(false));

			act(() => result.current.actions.startAdd());
			let picking: Promise<void> | undefined;
			act(() => {
				picking = result.current.actions.pickIdentityFile();
			});
			await waitFor(() => expect(result.current.form.identityFile).toBe("/keys/slow-fs"));
			expect(result.current.identityFilePicking).toBe(false);
			expect(result.current.identityFileFeedback).toEqual({ tone: "muted", text: "sshIdentityFileChecking" });

			await act(async () => {
				resolveInspect?.({ ok: true, resolvedPath: "/keys/slow-fs" });
				await picking;
			});
			expect(result.current.identityFileFeedback).toEqual({ tone: "muted", text: "sshIdentityFileOk" });
		});
	});


	it("测试连接按行记录进行中状态，结果留在该行", async () => {
		ssh.listHosts.mockResolvedValue([host]);
		ssh.testHost.mockResolvedValueOnce({
			ok: true,
			os: "Linux",
			arch: "x86_64",
			shell: "/bin/bash",
			homeDirectory: "/root",
			hasGit: true,
			hasRipgrep: true,
			error: "",
		});
		const { result } = renderModel();
		await waitFor(() => expect(result.current.hosts).toHaveLength(1));

		await act(async () => {
			await result.current.actions.test(host);
		});

		expect(result.current.testingId).toBeNull();
		expect(result.current.rowMessage.h1?.tone).toBe("success");
	});

	it("删除主机先弹确认，用户确认后才真的删", async () => {
		ssh.listHosts.mockResolvedValue([host]);
		const { result, store } = renderModel();
		await waitFor(() => expect(result.current.hosts).toHaveLength(1));

		act(() => result.current.actions.remove(host));

		const confirmation = store.get(confirmDialogAtom);
		expect(ssh.removeHost).not.toHaveBeenCalled();
		expect(confirmation).toMatchObject({ variant: "danger" });

		await act(async () => {
			confirmation?.onConfirm(false);
		});
		expect(ssh.removeHost).toHaveBeenCalledWith("h1");
	});

	it("主机仍被项目引用而删不掉时，把原因显示在该行", async () => {
		// 静默失败会让用户以为删掉了，实际列表没变。
		ssh.listHosts.mockResolvedValue([host]);
		ssh.removeHost.mockRejectedValueOnce(new Error("SSH host h1 still has 2 project(s)."));
		const { result, store } = renderModel();
		await waitFor(() => expect(result.current.hosts).toHaveLength(1));

		act(() => result.current.actions.remove(host));
		await act(async () => {
			store.get(confirmDialogAtom)?.onConfirm(false);
		});

		await waitFor(() => expect(result.current.rowMessage.h1?.text).toContain("still has 2 project"));
	});
});

describe("连接探测结果分类", () => {
	const base = { ok: true, os: "Linux", arch: "x86_64", shell: "/bin/bash", homeDirectory: "/root", error: "" };

	it("失败时带回原始报错，供二级披露展示", () => {
		expect(classifyProbe({ ...base, ok: false, hasGit: false, hasRipgrep: false, error: "Connection refused" })).toEqual(
			{ kind: "failed", details: "Connection refused" },
		);
	});

	it("连上且工具齐全", () => {
		expect(classifyProbe({ ...base, hasGit: true, hasRipgrep: true })).toEqual({
			kind: "ok",
			platform: "Linux x86_64",
		});
	});

	it("连上但缺工具，单独成一类而不是报成失败", () => {
		// 远端没有 git 时项目照样能建、文件照样能读写；报成失败会让用户去查一台好机器。
		expect(classifyProbe({ ...base, hasGit: false, hasRipgrep: true })).toEqual({
			kind: "ok-missing-tools",
			platform: "Linux x86_64",
			tools: "git",
		});
	});
});

describe("主机地址与用户名", () => {
	it("拆分与拼回 user@host，别名没有用户名", () => {
		expect(splitTarget("root@box")).toEqual({ username: "root", host: "box" });
		expect(splitTarget("relay")).toEqual({ username: "", host: "relay" });
		expect(composeTarget("root", "box")).toBe("root@box");
		expect(composeTarget(" ", "relay")).toBe("relay");
	});
});
