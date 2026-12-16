import type {
	IdentityFileError,
	IdentityFileInspection,
	SshHostFormInput,
	SshHostProbe,
	SshHostSummary,
	WslDistroInfo,
} from "@preload/api-types/ssh";
import { confirmDialogAtom } from "@shared/store/atoms";
import { useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { IDENTITY_FILE_EXTENSIONS, normalizeIdentityFilePath } from "@/shared/ssh-identity-file";

export interface SshHostFormState {
	/** 主机种类：SSH 主机，或本机的一个 WSL 发行版（ADR-0169）。 */
	kind: "ssh" | "wsl";
	/** WSL 发行版名（`kind === "wsl"` 时使用）。 */
	distro: string;
	label: string;
	/** 主机地址：IP、域名，或 ~/.ssh/config 里的别名。 */
	host: string;
	/** 用户名，可空（空则由 ssh config 或本机用户名决定）。 */
	username: string;
	port: string;
	identityFile: string;
	authMethod: "key" | "password";
	password: string;
}

/** 某一行的探测结果。成功与失败都留在行内，不打断用户去看别处。 */
export interface SshHostRowMessage {
	tone: "success" | "error";
	text: string;
	/** 原始 stderr。默认折叠——它对定位问题有用，但不该当作首行文案。 */
	details?: string;
}

/** 私钥路径检查后给用户看的单行反馈。 */
export interface SshIdentityFileFeedback {
	tone: "muted" | "warning" | "error";
	text: string;
}

type IdentityFileStatus =
	| { kind: "idle" }
	| { kind: "checking" }
	| { kind: "done"; inspection: IdentityFileInspection };

const IDENTITY_FILE_ERROR_KEY = {
	empty: "sshIdentityFileErrorEmpty",
	invalid: "sshIdentityFileErrorInvalid",
	"not-found": "sshIdentityFileErrorNotFound",
	"not-a-file": "sshIdentityFileErrorNotAFile",
	unreadable: "sshIdentityFileErrorUnreadable",
} as const satisfies Record<IdentityFileError, string>;

export interface SshHostsSettingsLabels {
	title: string;
	description: string;
	loading: string;
	section: string;
	add: string;
	addTitle: string;
	editTitle: string;
	save: string;
	cancel: string;
	empty: string;
	emptyHint: string;
	importFromConfig: string;
	importNone: string;
	importDone: string;
	fieldLabel: string;
	fieldLabelHint: string;
	kindSsh: string;
	kindWsl: string;
	fieldDistro: string;
	fieldDistroHint: string;
	/** WSL 发行版下拉的文案。 */
	wsl: {
		label: string;
		hint: string;
		placeholder: string;
		none: string;
		refresh: string;
		showInternal: string;
	};
	fieldHost: string;
	fieldHostHint: string;
	fieldUsername: string;
	fieldUsernameHint: string;
	passwordIgnoresConfigKey: string;
	fieldPort: string;
	fieldIdentityFile: string;
	fieldIdentityFileHint: string;
	identityFilePick: string;
	identityFileDialogTitle: string;
	identityFileFilterPrivateKey: string;
	identityFileFilterAll: string;
	authKey: string;
	authPassword: string;
	fieldPassword: string;
	fieldPasswordHint: string;
	fieldPasswordSavedHint: string;
	test: string;
	testing: string;
	testDetails: string;
	edit: string;
	remove: string;
	removeTitle: string;
	removeConfirm: string;
	statusConnected: string;
	statusUnverifiable: string;
	statusUnknown: string;
}

export interface SshHostsSettingsModel {
	loading: boolean;
	hosts: readonly SshHostSummary[];
	/** 正在编辑的主机 id；`"new"` 表示新增表单展开中；null 表示表单关闭。 */
	editingId: string | "new" | null;
	form: SshHostFormState;
	saving: boolean;
	formError: string | null;
	/** 私钥路径检查结果的就地提示；只作提示，不阻止保存。 */
	identityFileFeedback: SshIdentityFileFeedback | null;
	/** 原生文件选择框打开期间为 true，按钮据此禁用，避免重复弹框。 */
	identityFilePicking: boolean;
	/** 正在测试的主机 id。按行记录而不是全局布尔，多台主机可各自独立测试。 */
	testingId: string | null;
	rowMessage: Readonly<Record<string, SshHostRowMessage>>;
	importing: boolean;
	/** 本机已安装的 WSL 发行版（含内部发行版，由界面决定是否展示）。 */
	wslDistros: readonly WslDistroInfo[];
	wslDistrosLoading: boolean;
	labels: SshHostsSettingsLabels;
	actions: {
		startAdd: () => void;
		startEdit: (host: SshHostSummary) => void;
		cancelEdit: () => void;
		setForm: (patch: Partial<SshHostFormState>) => void;
		submit: () => Promise<void>;
		/** 打开原生单选文件框挑私钥；取消保留原值，选中后立刻检查可用性与权限。 */
		pickIdentityFile: () => Promise<void>;
		/** 按当前输入重新检查私钥路径（手动输入框失焦时调用）。 */
		inspectIdentityFile: () => Promise<void>;
		test: (host: SshHostSummary) => Promise<void>;
		remove: (host: SshHostSummary) => void;
		importFromConfig: () => Promise<void>;
		refreshWslDistros: () => Promise<void>;
	};
}

const EMPTY_FORM: SshHostFormState = {
	kind: "ssh",
	distro: "",
	label: "",
	host: "",
	username: "",
	port: "",
	identityFile: "",
	authMethod: "key",
	password: "",
};

export function useSshHostsSettingsModel(): SshHostsSettingsModel {
	const { t } = useTranslation("settings");
	const setConfirm = useSetAtom(confirmDialogAtom);
	const [loading, setLoading] = useState(true);
	const [hosts, setHosts] = useState<readonly SshHostSummary[]>([]);
	const [editingId, setEditingId] = useState<string | "new" | null>(null);
	const [form, setFormState] = useState<SshHostFormState>(EMPTY_FORM);
	const [saving, setSaving] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);
	const [identityFilePicking, setIdentityFilePicking] = useState(false);
	const [identityFileStatus, setIdentityFileStatus] = useState<IdentityFileStatus>({ kind: "idle" });
	// 连续输入/失焦会并发多次检查，只采纳最后一次发起的结果。
	const inspectSeqRef = useRef(0);
	// 选择框结果与错误只属于发起它的编辑会话；期间切了主机就丢弃，否则会写进别人的表单。
	const formSessionRef = useRef(0);
	const [testingId, setTestingId] = useState<string | null>(null);
	const [rowMessage, setRowMessage] = useState<Record<string, SshHostRowMessage>>({});
	const [importing, setImporting] = useState(false);
	const [wslDistros, setWslDistros] = useState<readonly WslDistroInfo[]>([]);
	const [wslDistrosLoading, setWslDistrosLoading] = useState(true);

	const refresh = useCallback(async () => {
		setHosts(await window.vetta.ssh.listHosts());
	}, []);

	/**
	 * 发行版列表只在需要时读：Windows 上每次 `wsl.exe -l` 都是几百毫秒的进程启动，
	 * 打开设置页就等它没有意义。用户切到「本机 WSL」或打开编辑框时再读。
	 */
	const refreshWslDistros = useCallback(async () => {
		setWslDistrosLoading(true);
		try {
			setWslDistros(await window.vetta.ssh.listWslDistros());
		} catch {
			// 读不到就退化成空列表，用户可以自己填；这里不该拦住新建主机。
			setWslDistros([]);
		} finally {
			setWslDistrosLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh().finally(() => setLoading(false));
		// 主机状态由后台动作（工具调用、文件树刷新）改变，不经过本页面；没有这条订阅
		// 列表会一直停在打开设置页那一刻的状态上。
		const offHosts = window.vetta.ssh.onHostsChanged(() => void refresh());
		const offStatus = window.vetta.ssh.onHostStatusChanged(({ hostId, status }) => {
			setHosts((previous) => previous.map((host) => (host.id === hostId ? { ...host, status } : host)));
		});
		return () => {
			offHosts();
			offStatus();
		};
	}, [refresh]);

	const setForm = useCallback(
		(patch: Partial<SshHostFormState>) => {
			setFormState((previous) => ({ ...previous, ...patch }));
			// 用户一开始改动就清掉上次的报错，避免旧错误跟着新输入继续显示。
			setFormError(null);
			// 路径一改，旧路径的检查结论就不再属于当前输入：作废待定结果并清掉旧提示。
			// 失焦后的下一次检查会重建它；不这样做，慢到的旧响应会贴在错误的值旁边。
			if (patch.identityFile !== undefined) {
				inspectSeqRef.current += 1;
				setIdentityFileStatus({ kind: "idle" });
			}
			// 切到 WSL 时补读一次发行版：用户刚点「本机 WSL」就应当看到可选列表。
			if (patch.kind === "wsl") void refreshWslDistros();
		},
		[refreshWslDistros],
	);

	/** 切换或结束编辑会话：作废待定检查，并让还在路上的选择框结果失效。 */
	const beginEditSession = useCallback(() => {
		inspectSeqRef.current += 1;
		formSessionRef.current += 1;
	}, []);

	const startAdd = useCallback(() => {
		beginEditSession();
		setFormState(EMPTY_FORM);
		setFormError(null);
		setIdentityFileStatus({ kind: "idle" });
		setEditingId("new");
	}, [beginEditSession]);

	/**
	 * 异步检查私钥路径：只在主进程做 stat/access，不读内容；空串直接回到未检查状态。
	 * 无权限、不存在、不是普通文件、POSIX 权限过宽都由检查结果区分，界面只负责展示。
	 */
	const inspectIdentityPath = useCallback(async (raw: string) => {
		const seq = ++inspectSeqRef.current;
		const value = normalizeIdentityFilePath(raw);
		if (value.length === 0) {
			setIdentityFileStatus({ kind: "idle" });
			return;
		}
		setIdentityFileStatus({ kind: "checking" });
		try {
			const inspection = await window.vetta.ssh.inspectIdentityFile(value);
			if (seq !== inspectSeqRef.current) return;
			setIdentityFileStatus({ kind: "done", inspection });
		} catch {
			if (seq !== inspectSeqRef.current) return;
			// 检查通道自身失败（如 IPC 中断）：按不可读提示，不动用户输入。
			setIdentityFileStatus({
				kind: "done",
				inspection: { ok: false, resolvedPath: value, error: "unreadable" },
			});
		}
	}, []);

	const startEdit = useCallback(
		(host: SshHostSummary) => {
			const kind = host.kind === "wsl" ? "wsl" : "ssh";
			beginEditSession();
			setFormState({
				kind,
				distro: kind === "wsl" ? host.target : "",
				label: host.label,
				...splitTarget(kind === "wsl" ? "" : host.target),
				port: host.port === undefined ? "" : String(host.port),
				identityFile: host.identityFile ?? "",
				authMethod: host.authMethod ?? "key",
				password: "",
			});
			setFormError(null);
			setEditingId(host.id);
			if (host.identityFile?.trim()) void inspectIdentityPath(host.identityFile);
			else setIdentityFileStatus({ kind: "idle" });
		},
		[beginEditSession, inspectIdentityPath],
	);

	const cancelEdit = useCallback(() => {
		beginEditSession();
		setEditingId(null);
		setFormError(null);
		setIdentityFileStatus({ kind: "idle" });
	}, [beginEditSession]);

	/** 打开原生单选文件对话框选私钥；取消时保留原输入与已有提示。 */
	const pickIdentityFile = useCallback(async () => {
		if (editingId === null || identityFilePicking) return;
		setIdentityFilePicking(true);
		const session = formSessionRef.current;
		let selected: string | null = null;
		try {
			selected = await window.vetta.dialog.selectFile({
				title: t("sshIdentityFileDialogTitle"),
				defaultPath: normalizeIdentityFilePath(form.identityFile) || undefined,
				filters: [
					{ name: t("sshIdentityFileFilterPrivateKey"), extensions: [...IDENTITY_FILE_EXTENSIONS] },
					{ name: t("sshIdentityFileFilterAll"), extensions: ["*"] },
				],
			});
		} catch (error) {
			if (session !== formSessionRef.current) return;
			setFormError(toMessage(error));
			return;
		} finally {
			// 对话框关闭即释放按钮锁，不等后续异步路径检查；慢文件系统不该一直禁用「选择文件」。
			setIdentityFilePicking(false);
		}
		if (selected === null) return;
		// 用户可能在选择框还开着时就取消了编辑、打开了另一台主机：旧会话的结果不能落进新表单。
		if (session !== formSessionRef.current) return;
		setForm({ identityFile: selected });
		await inspectIdentityPath(selected);
	}, [editingId, form.identityFile, identityFilePicking, inspectIdentityPath, setForm, t]);

	const inspectIdentityFile = useCallback(async () => {
		await inspectIdentityPath(form.identityFile);
	}, [form.identityFile, inspectIdentityPath]);

	const submit = useCallback(async () => {
		if (editingId === null) return;
		// WSL 发行版没有端口、用户名与认证方式：target 就是发行版名，其余字段一律不带。
		const input: SshHostFormInput =
			form.kind === "wsl"
				? (() => {
						const distro = form.distro.trim();
						return { kind: "wsl" as const, target: distro, label: form.label.trim() || distro };
					})()
				: (() => {
						const port = form.port.trim();
						const target = composeTarget(form.username, form.host);
						return {
							label: form.label.trim() || target,
							target,
							...(port ? { port: Number(port) } : {}),
							...(form.authMethod === "password"
								? { authMethod: "password" as const, ...(form.password ? { password: form.password } : {}) }
								: normalizeIdentityFilePath(form.identityFile)
									? { identityFile: normalizeIdentityFilePath(form.identityFile) }
									: {}),
						};
					})();
		setSaving(true);
		setFormError(null);
		try {
			if (editingId === "new") await window.vetta.ssh.createHost(input);
			else await window.vetta.ssh.updateHost({ ...input, id: editingId });
			// 保存成功即结束这次编辑会话：仍开着的选择框不该把结果写回之后打开的表单。
			beginEditSession();
			setEditingId(null);
			await refresh();
		} catch (error) {
			// 表单保持打开且保留已输入内容：让用户在原地改，而不是重填一遍。
			setFormError(toMessage(error));
		} finally {
			setSaving(false);
		}
	}, [beginEditSession, editingId, form, refresh]);

	const test = useCallback(
		async (host: SshHostSummary) => {
			setTestingId(host.id);
			setRowMessage((previous) => {
				const { [host.id]: _removed, ...rest } = previous;
				return rest;
			});
			try {
				const outcome = classifyProbe(await window.vetta.ssh.testHost(host.id));
				// 连上了就只说连上了。远端缺 rg / fd 不在这里提——测连接的时刻对此无从下手，
				// 而真正用到搜索工具时，远端执行层会点名是哪台主机缺了哪个命令
				// （packages/runtime-ssh/src/ssh-tool-process.ts）。
				const message: SshHostRowMessage =
					outcome.kind === "failed"
						? { tone: "error", text: t("sshTestFailed"), details: outcome.details }
						: { tone: "success", text: t("sshTestOk", { platform: outcome.platform }) };
				setRowMessage((previous) => ({ ...previous, [host.id]: message }));
			} catch (error) {
				setRowMessage((previous) => ({
					...previous,
					[host.id]: { tone: "error", text: t("sshTestFailed"), details: toMessage(error) },
				}));
			} finally {
				setTestingId(null);
			}
		},
		[t],
	);

	const remove = useCallback(
		(host: SshHostSummary) => {
			setConfirm({
				title: t("sshRemoveTitle"),
				message: t("sshRemoveConfirm", { name: host.label }),
				confirmLabel: t("sshRemove"),
				variant: "danger",
				onConfirm: () => {
					void window.vetta.ssh
						.removeHost(host.id)
						.then(() => refresh())
						.catch((error: unknown) => {
							// 主机仍被项目引用是最常见的失败，原因要让用户看见而不是静默失败。
							setRowMessage((previous) => ({
								...previous,
								[host.id]: { tone: "error", text: toMessage(error) },
							}));
						});
				},
			});
		},
		[refresh, setConfirm, t],
	);

	const importFromConfig = useCallback(async () => {
		setImporting(true);
		try {
			const aliases = await window.vetta.ssh.listConfigAliases();
			const added = await window.vetta.ssh.importFromConfig(aliases);
			await refresh();
			setConfirm({
				title: t("sshImportFromConfig"),
				message: added.length === 0 ? t("sshImportNone") : t("sshImportDone", { count: added.length }),
				variant: "default",
				onConfirm: () => {},
			});
		} finally {
			setImporting(false);
		}
	}, [refresh, setConfirm, t]);

	const labels = useMemo<SshHostsSettingsLabels>(
		() => ({
			title: t("tabSshHosts"),
			description: t("sshHostsDescription"),
			loading: t("loading"),
			section: t("section_ssh-hosts-list"),
			add: t("sshAddHost"),
			addTitle: t("sshAddHost"),
			editTitle: t("sshEditHost"),
			save: t("sshSaveHost"),
			cancel: t("cancel"),
			empty: t("sshHostsEmpty"),
			emptyHint: t("sshHostsEmptyHint"),
			importFromConfig: t("sshImportFromConfig"),
			importNone: t("sshImportNone"),
			importDone: t("sshImportDone", { count: 0 }),
			fieldLabel: t("sshFieldLabel"),
			fieldLabelHint: t("sshFieldLabelHint"),
			kindSsh: t("sshKindSsh"),
			kindWsl: t("sshKindWsl"),
			fieldDistro: t("sshFieldDistro"),
			wsl: {
				label: t("wslDistroLabel"),
				hint: t("wslDistroHint"),
				placeholder: t("wslDistroPlaceholder"),
				none: t("wslDistroNone"),
				refresh: t("wslDistroRefresh"),
				showInternal: t("wslDistroShowInternal"),
			},
			fieldDistroHint: t("sshFieldDistroHint"),
			fieldHost: t("sshFieldHost"),
			fieldHostHint: t("sshFieldHostHint"),
			fieldUsername: t("sshFieldUsername"),
			fieldUsernameHint: t("sshFieldUsernameHint"),
			passwordIgnoresConfigKey: t("sshPasswordIgnoresConfigKey"),
			fieldPort: t("sshFieldPort"),
			fieldIdentityFile: t("sshFieldIdentityFile"),
			fieldIdentityFileHint: t("sshFieldIdentityFileHint"),
			identityFilePick: t("sshIdentityFilePick"),
			identityFileDialogTitle: t("sshIdentityFileDialogTitle"),
			identityFileFilterPrivateKey: t("sshIdentityFileFilterPrivateKey"),
			identityFileFilterAll: t("sshIdentityFileFilterAll"),
			authKey: t("sshAuthKey"),
			authPassword: t("sshAuthPassword"),
			fieldPassword: t("sshFieldPassword"),
			fieldPasswordHint: t("sshFieldPasswordHint"),
			fieldPasswordSavedHint: t("sshFieldPasswordSavedHint"),
			test: t("sshTest"),
			testing: t("sshTesting"),
			testDetails: t("sshTestDetails"),
			edit: t("sshEditHost"),
			remove: t("sshRemove"),
			removeTitle: t("sshRemoveTitle"),
			removeConfirm: t("sshRemoveConfirm", { name: "" }),
			statusConnected: t("sshStatusConnected"),
			statusUnverifiable: t("sshStatusUnverifiable"),
			statusUnknown: t("sshStatusUnknown"),
		}),
		[t],
	);

	const identityFileFeedback = useMemo<SshIdentityFileFeedback | null>(() => {
		if (identityFileStatus.kind === "idle") return null;
		if (identityFileStatus.kind === "checking") return { tone: "muted", text: t("sshIdentityFileChecking") };
		const { inspection } = identityFileStatus;
		if (!inspection.ok) {
			return { tone: "error", text: t(IDENTITY_FILE_ERROR_KEY[inspection.error ?? "unreadable"]) };
		}
		if (inspection.warning === "permissions-too-open") {
			return { tone: "warning", text: t("sshIdentityFileWarningPermissions") };
		}
		return { tone: "muted", text: t("sshIdentityFileOk", { path: inspection.resolvedPath }) };
	}, [identityFileStatus, t]);

	return {
		loading,
		hosts,
		editingId,
		form,
		saving,
		formError,
		identityFileFeedback,
		identityFilePicking,
		testingId,
		rowMessage,
		importing,
		wslDistros,
		wslDistrosLoading,
		labels,
		actions: {
			startAdd,
			startEdit,
			cancelEdit,
			setForm,
			submit,
			pickIdentityFile,
			inspectIdentityFile,
			test,
			remove,
			importFromConfig,
			refreshWslDistros,
		},
	};
}

/**
 * 探测结果分三种情况，供调用方挑文案。
 *
 * 判定与文案分开：i18n 的 key 是字面量类型，把 `t` 当参数透传过不了类型检查；拆开
 * 之后这段判断也能独立测试。
 *
 * 「连上了但缺工具」必须与「连上了」区分开：远端没有 git 时用户照样能建项目、能读写
 * 文件，只是 Agent 跑 git 会失败——报成连接失败会让他去查一台其实好好的机器。
 */
export type SshProbeOutcome =
	| { kind: "failed"; details: string }
	| { kind: "ok"; platform: string }
	| { kind: "ok-missing-tools"; platform: string; tools: string };

export function classifyProbe(probe: SshHostProbe): SshProbeOutcome {
	if (!probe.ok) return { kind: "failed", details: probe.error };
	const platform = [probe.os, probe.arch].filter(Boolean).join(" ");
	const missing = [probe.hasGit ? "" : "git", probe.hasRipgrep ? "" : "rg"].filter((tool) => tool.length > 0);
	if (missing.length === 0) return { kind: "ok", platform };
	return { kind: "ok-missing-tools", platform, tools: missing.join("、") };
}

/** `user@host` 拆成两个输入框；别名或纯主机名没有用户名。 */
export function splitTarget(target: string): { host: string; username: string } {
	const at = target.lastIndexOf("@");
	return at <= 0 ? { host: target, username: "" } : { username: target.slice(0, at), host: target.slice(at + 1) };
}

export function composeTarget(username: string, host: string): string {
	const name = username.trim();
	return name ? `${name}@${host.trim()}` : host.trim();
}

function toMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
