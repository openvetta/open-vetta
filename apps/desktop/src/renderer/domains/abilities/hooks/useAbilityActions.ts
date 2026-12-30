/**
 * 能力操作层：三条安装轨道（skills 目录 / plugins 目录 / mcp.json）的差异只在这里展开。
 * 每个操作统一登记 busy id、刷新数据源，并保留错误反馈。
 */
import type { McpServerConfigData, OpenMarketplaceMcpRuntimeProgress, PluginPermission } from "@preload/api";
import { i18n } from "@shared/i18n";
import type { MarketAbility } from "@shared/lib/api";
import { ipcErrorMessage } from "@shared/lib/ipc-error";
import { requestPluginPackageInstallAtom } from "@shared/store/plugin-package-install-atoms";
import { showToast } from "@shared/store/toast-atoms";
import { useSetAtom } from "jotai";
import { useCallback, useMemo, useState } from "react";
import type { McpSettingsModel } from "../../settings/components/useMcpSettingsModel";
import { canMakeSwarmSkill } from "../lib/ability-catalog-query";
import { type InstallOutcome, installSelectedBundleMembers } from "../lib/install-bundle-members";
import { changeSet } from "../lib/plugin-setup-draft";
import type {
	AbilityItem,
	AbilityOperation,
	AbilityOperationProgress,
	BundleAbility,
	McpAbility,
	PluginAbility,
	PluginChangeSet,
} from "../types";

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Reloading a plugin can tear down the renderer-side bridge while the IPC
 * response is still in flight.  In that narrow lifecycle window Electron
 * reports AbortError even though the main process has already applied the
 * new plugin version.  Callers must verify the installed record before
 * deciding whether this is a real failure.
 */
export function isPluginLifecycleAbortError(error: unknown): boolean {
	if (typeof error === "object" && error !== null && "name" in error) {
		if ((error as { name?: unknown }).name === "AbortError") return true;
	}
	return errorMessage(error).toLowerCase().includes("operation was aborted");
}

function hasChanges<T extends string>(changes: PluginChangeSet<T>): boolean {
	return changes.added.length > 0 || changes.removed.length > 0;
}

export type AbilityBatchOutcome =
	| { readonly status: "updated" }
	| { readonly status: "manual"; readonly pluginSetup?: PluginAbility };

export interface AbilityActions {
	busyIds: ReadonlySet<string>;
	operationById: ReadonlyMap<string, AbilityOperation>;
	operationProgressById: ReadonlyMap<string, AbilityOperationProgress>;
	error: string | null;
	install: (item: AbilityItem) => void;
	/** 批量更新里的一项：不弹窗也不逐条提示，要用户处理的部分交回给调用方；失败时抛出。 */
	updateInBatch: (item: AbilityItem) => Promise<AbilityBatchOutcome>;
	/** 打开一次更新留下的权限确认。 */
	openPluginSetup: (setup: PluginAbility) => void;
	installBundleMembers: (bundle: BundleAbility, members: AbilityItem[]) => void;
	uninstall: (item: AbilityItem) => void;
	toggle: (item: AbilityItem) => void;
	/** 普通技能加上蜂巢标记；写入后技能列表刷新，它挪进蜂巢技能组。 */
	makeSwarmSkill: (item: AbilityItem) => void;
	setPluginPermission: (item: PluginAbility, permission: PluginPermission, granted: boolean) => void;
	/** 装完那次的启用、权限与命令授权一起落盘：草稿在弹窗里攒着，点确认才走到这里。 */
	applyPluginSetup: (
		item: PluginAbility,
		next: { enabled: boolean; grantedPermissions: PluginPermission[]; grantedCommands: string[] },
	) => Promise<void>;
	setPluginCommand: (item: PluginAbility, command: string, granted: boolean) => void;
	reloadPlugin: (item: PluginAbility) => void;
	uninstallMembers: (members: AbilityItem[]) => void;
	importSkillArchive: (file: File) => void;
	importPluginArchive: (file: File) => void;
	/** 把已装插件导出成 `.vettapkg`；`name` 是界面上显示的名字。 */
	sharePlugin: (item: PluginAbility, name: string) => Promise<void>;
	importing: boolean;
	/** 刚装好、待提示配置权限的插件 slug；用完由 dismissPermissionPrompt 清空。 */
	permissionPromptSlug: string | null;
	pendingPluginSetup: PluginAbility | null;
	dismissPermissionPrompt: () => void;
	/** 待提示「安装后还要在对话里完成一步」的 MCP 能力 id。 */
	setupPromptId: string | null;
	promptMcpSetup: (item: McpAbility) => void;
	dismissSetupPrompt: () => void;
}

/** 更新后的插件与原来声明的权限、指令有出入时，返回要给用户确认的内容。 */
async function readPluginUpdateSetup(item: PluginAbility): Promise<PluginAbility | null> {
	const installedPlugin = (await window.vetta.plugins.listAll?.())?.find((plugin) => plugin.id === item.slug);
	if (!installedPlugin) return null;
	const permissionChanges = changeSet(item.permissions, installedPlugin.permissions);
	const commandChanges = changeSet(item.commands, installedPlugin.declaredCommands);
	if (!hasChanges(permissionChanges) && !hasChanges(commandChanges)) return null;
	return {
		...item,
		installed: true,
		enabled: installedPlugin.enabled,
		busy: false,
		plugin: installedPlugin,
		permissions: installedPlugin.permissions,
		grantedPermissions: installedPlugin.grantedPermissions,
		commands: installedPlugin.declaredCommands,
		grantedCommands: installedPlugin.grantedCommandNames,
		permissionChanges,
		commandChanges,
		setupMode: "update",
	};
}

export function useAbilityActions({
	mcp,
	refresh,
	refreshLocalInstallState,
}: {
	mcp: McpSettingsModel;
	refresh: () => void;
	refreshLocalInstallState?: () => Promise<void>;
}): AbilityActions {
	const requestPluginPackageInstall = useSetAtom(requestPluginPackageInstallAtom);
	const refreshLocal = refreshLocalInstallState ?? (async () => refresh());
	const [operationById, setOperationById] = useState<ReadonlyMap<string, AbilityOperation>>(
		() => new Map<string, AbilityOperation>(),
	);
	const [operationProgressById, setOperationProgressById] = useState<ReadonlyMap<string, AbilityOperationProgress>>(
		() => new Map<string, AbilityOperationProgress>(),
	);
	const busyIds = useMemo<ReadonlySet<string>>(() => new Set(operationById.keys()), [operationById]);
	const [error, setError] = useState<string | null>(null);
	const [importing, setImporting] = useState(false);
	const [permissionPromptSlug, setPermissionPromptSlug] = useState<string | null>(null);
	const [pendingPluginSetup, setPendingPluginSetup] = useState<PluginAbility | null>(null);
	const [setupPromptId, setSetupPromptId] = useState<string | null>(null);

	const reloadPluginAndConfirm = useCallback(async (item: PluginAbility): Promise<void> => {
		try {
			await window.vetta.plugins.reload(item.slug);
			return;
		} catch (error: unknown) {
			if (!isPluginLifecycleAbortError(error)) throw error;
			const installed = await window.vetta.plugins.listAll?.();
			const current = installed?.find((plugin) => plugin.id === item.slug);
			const expectedVersion = item.pendingVersion ?? item.localVersion ?? item.version;
			if (!current || (current.pendingVersion && current.pendingVersion !== expectedVersion)) throw error;
			// `version` is the downloaded manifest version and may be newer while
			// still pending.  Only an activeVersion match proves reload completed.
			if (expectedVersion && (current.activeVersion !== expectedVersion || current.pendingVersion)) throw error;
		}
	}, []);

	const run = useCallback(
		(
			id: string,
			initialOperation: AbilityOperation,
			operation: (
				setOperation: (next: AbilityOperation, progress?: AbilityOperationProgress) => void,
			) => Promise<void>,
		): Promise<void> => {
			setOperationById((prev) => new Map(prev).set(id, initialOperation));
			setOperationProgressById((prev) => {
				const next = new Map(prev);
				next.delete(id);
				return next;
			});
			setError(null);
			const setOperation = (nextOperation: AbilityOperation, progress?: AbilityOperationProgress): void => {
				setOperationById((prev) => new Map(prev).set(id, nextOperation));
				setOperationProgressById((prev) => {
					const next = new Map(prev);
					if (progress) next.set(id, progress);
					else next.delete(id);
					return next;
				});
			};
			const task = operation(setOperation)
				.catch((err: unknown) => {
					setError(errorMessage(err));
					throw err;
				})
				.finally(async () => {
					setOperation("refreshing");
					try {
						await refreshLocal();
					} catch (err: unknown) {
						setError(errorMessage(err));
					}
					setOperationById((prev) => {
						const next = new Map(prev);
						next.delete(id);
						return next;
					});
					setOperationProgressById((prev) => {
						const next = new Map(prev);
						next.delete(id);
						return next;
					});
				});
			void task.catch(() => undefined);
			return task;
		},
		[refreshLocal],
	);

	const installSkill = useCallback(
		async (item: AbilityItem, setOperation?: (next: AbilityOperation) => void): Promise<InstallOutcome> => {
			if (item.type !== "skill") return "skipped";
			if (item.origin?.kind === "github-marketplace") {
				if (!item.installed) setOperation?.("checkingSource");
				await window.vetta.abilities.installOpenAbility(item.type, item.slug, item.origin.sourceId);
				setOperation?.("installing");
				return "installed";
			}
			if (item.repositoryOrigin) {
				await window.vetta.abilities.updateFromGitHub("skill", item.slug);
				return "installed";
			}
			// 其它来源没有可安装的产物。
			return "skipped";
		},
		[],
	);

	const openPluginSetup = useCallback((setup: PluginAbility): void => {
		setPendingPluginSetup(setup);
		setPermissionPromptSlug(setup.slug);
	}, []);

	const finishPluginInstall = useCallback(
		async (item: PluginAbility): Promise<void> => {
			if (item.installed) {
				const setup = await readPluginUpdateSetup(item);
				if (setup) {
					openPluginSetup(setup);
					return;
				}
				showToast({
					variant: "success",
					message: i18n.t("abilities:message.updatedAndReloaded", {
						name: item.title,
						version: item.version,
					}),
				});
				return;
			}
			const installedPlugin = (await window.vetta.plugins.listAll?.())?.find((plugin) => plugin.id === item.slug);
			if (installedPlugin) {
				setPendingPluginSetup({
					...item,
					installed: true,
					enabled: installedPlugin.enabled,
					busy: false,
					plugin: installedPlugin,
					grantedPermissions: installedPlugin.grantedPermissions,
					grantedCommands: installedPlugin.grantedCommandNames,
					setupMode: "install",
				});
			}
			setPermissionPromptSlug(item.slug);
		},
		[openPluginSetup],
	);

	const installPlugin = useCallback(
		async (item: PluginAbility, setOperation?: (next: AbilityOperation) => void): Promise<InstallOutcome> => {
			if (item.origin?.kind === "github-marketplace") {
				if (!item.installed) setOperation?.("checkingSource");
				await window.vetta.abilities.installOpenAbility("plugin", item.slug, item.origin.sourceId);
				setOperation?.("installing");
				await finishPluginInstall(item);
				return "installed";
			}
			if (item.repositoryOrigin) {
				await window.vetta.abilities.updateFromGitHub("plugin", item.slug);
				await finishPluginInstall(item);
				return "installed";
			}
			return "skipped";
		},
		[finishPluginInstall],
	);

	const installMcp = useCallback(
		async (
			item: McpAbility,
			setOperation?: (next: AbilityOperation, progress?: AbilityOperationProgress) => void,
			/** 批量更新：装过的能力不再逐个提示去完成首次登录。 */
			quiet = false,
		): Promise<InstallOutcome> => {
			// bundle 的私有内联成员：没有市场行，配置直接来自 bundle 声明
			if (item.inlineConfig) {
				await mcp.onAddRemoteServer({
					id: item.slug,
					name: item.serverName,
					display_name: item.title,
					description: item.description,
					icon: item.icon,
					config: item.inlineConfig as unknown as McpServerConfigData,
				});
				return "installed";
			}
			const market = item.market as (MarketAbility & { configVersion?: number }) | undefined;
			const installOptions = {
				abilityVersion: market?.version,
				...(item.origin ? { origin: item.origin } : {}),
				...(market?.configVersion ? { configVersion: market.configVersion } : {}),
				catalogId: item.id,
				slug: item.slug,
				runtimeName: item.serverName,
			};
			let preparedServer: McpServerConfigData | undefined;
			if (item.origin?.kind === "github-marketplace") {
				const unsubscribe =
					window.vetta.abilities.onMcpRuntimeProgress?.((progress: OpenMarketplaceMcpRuntimeProgress) => {
						if (progress.sourceId !== item.origin?.sourceId || progress.slug !== item.slug) return;
						setOperation?.("installing", progress);
					}) ?? (() => undefined);
				try {
					preparedServer = await window.vetta.abilities.prepareOpenMcpAbility(item.slug, item.origin.sourceId);
				} finally {
					unsubscribe();
				}
			}
			if (item.preset) {
				const result = await mcp.onAddBuiltinServer(
					preparedServer ? { ...item.preset, config: preparedServer } : item.preset,
					installOptions,
				);
				// 装完就把「还要在对话里扫码/登录一次」摆到用户面前，否则只剩一个待配置角标。
				if (!quiet && result === "installed" && item.preset.postInstallSetup) setSetupPromptId(item.id);
				return result;
			}
			if (market) {
				await mcp.onAddRemoteServer(
					{
						id: item.slug,
						name: item.serverName,
						display_name: item.title,
						description: item.description,
						icon: item.icon || undefined,
						config: (preparedServer ??
							(market.config.mcp as unknown as McpServerConfigData)) as McpServerConfigData,
					},
					installOptions,
				);
				return "installed";
			}
			return "skipped";
		},
		[mcp],
	);

	const installOne = useCallback(
		async (
			item: AbilityItem,
			setOperation?: (next: AbilityOperation, progress?: AbilityOperationProgress) => void,
		): Promise<InstallOutcome> => {
			if (item.installConflictIds?.length) {
				throw new Error(i18n.t("abilities:error.installSourceConflict"));
			}
			if (item.type === "plugin") return installPlugin(item, setOperation);
			if (item.type === "mcp") return installMcp(item, setOperation);
			if (item.type === "bundle") return "skipped";
			return installSkill(item, setOperation);
		},
		[installMcp, installPlugin, installSkill],
	);

	const uninstallOne = useCallback(
		async (item: AbilityItem): Promise<void> => {
			if (item.type === "plugin") {
				await window.vetta.plugins.uninstall(item.slug);
			} else if (item.type === "mcp") {
				await mcp.onDeleteServer(item.serverName);
				if (item.origin?.kind === "github-marketplace") {
					await window.vetta.abilities.removeOpenMcpRuntime(item.slug, item.origin.sourceId);
				}
			} else if (item.type === "skill") {
				await window.vetta.skills.uninstall(item.slug, item.type);
			} else {
				return;
			}
		},
		[mcp],
	);

	const installBundleMembers = useCallback(
		(bundle: BundleAbility, members: AbilityItem[]) => {
			if (members.length === 0) return;
			run(
				bundle.id,
				members.some((member) => member.installed) ? "updating" : "installing",
				async (setOperation) => {
					await installSelectedBundleMembers(members, (member) => installOne(member, setOperation));
				},
			);
		},
		[installOne, run],
	);

	const install = useCallback(
		(item: AbilityItem) => {
			if (item.readonly) return;
			if (item.type === "bundle") return;
			if (item.installConflictIds?.length) {
				setError(i18n.t("abilities:error.installSourceConflict"));
				return;
			}
			const initialOperation = item.installed ? "updating" : "installing";
			run(item.id, initialOperation, async (setOperation) => {
				await installOne(item, setOperation);
			});
		},
		[installOne, run],
	);

	const updateInBatch = useCallback(
		async (item: AbilityItem): Promise<AbilityBatchOutcome> => {
			let outcome: AbilityBatchOutcome = { status: "updated" };
			await run(item.id, "updating", async (setOperation) => {
				if (item.type === "plugin" && (item.origin?.kind === "github-marketplace" || item.repositoryOrigin)) {
					if (item.repositoryOrigin) await window.vetta.abilities.updateFromGitHub("plugin", item.slug);
					else await window.vetta.abilities.installOpenAbility("plugin", item.slug, item.origin?.sourceId);
					const setup = await readPluginUpdateSetup(item);
					// 只减不增的变更不需要用户点头：已有授权会自动收窄到新版本声明的范围。
					if (setup && (setup.permissionChanges?.added.length || setup.commandChanges?.added.length)) {
						outcome = { status: "manual", pluginSetup: setup };
					}
					return;
				}
				const result =
					item.type === "mcp" ? await installMcp(item, setOperation, true) : await installOne(item, setOperation);
				if (result === "needs-setup") outcome = { status: "manual" };
				if (result === "skipped") throw new Error(i18n.t("abilities:error.updateUnavailable"));
			});
			return outcome;
		},
		[installMcp, installOne, run],
	);

	const uninstall = useCallback(
		(item: AbilityItem) => {
			if (item.readonly || item.type === "bundle") return;
			run(item.id, "removing", () => uninstallOne(item));
		},
		[run, uninstallOne],
	);

	const uninstallMembers = useCallback(
		(members: AbilityItem[]) => {
			if (members.length === 0) return;
			const first = members[0];
			if (!first) return;
			run(first.id, "removing", async () => {
				for (const member of members) {
					await uninstallOne(member);
				}
			});
		},
		[run, uninstallOne],
	);

	const toggleOne = useCallback(
		async (item: AbilityItem): Promise<void> => {
			if (item.type === "plugin") {
				await window.vetta.plugins.setEnabled(item.slug, !item.enabled);
				return;
			}
			if (item.type === "mcp") {
				await mcp.onToggleDisabled(item.serverName);
				return;
			}
			if (item.type === "skill") {
				await window.vetta.skills.toggle(item.slug);
			}
		},
		[mcp],
	);

	const toggle = useCallback(
		(item: AbilityItem) => {
			if (item.readonly) return;
			if (item.type === "bundle") {
				const targets = item.memberItems.filter((member) => member.installed && member.enabled === item.enabled);
				run(item.id, item.enabled ? "disabling" : "enabling", async () => {
					for (const member of targets) await toggleOne(member);
				});
				return;
			}
			run(item.id, item.enabled ? "disabling" : "enabling", async () => {
				await toggleOne(item);
			});
		},
		[run, toggleOne],
	);

	const makeSwarmSkill = useCallback(
		(item: AbilityItem) => {
			if (!canMakeSwarmSkill(item)) return;
			run(item.id, "saving", () => window.vetta.skills.convertRegularToSwarm(item.slug));
		},
		[run],
	);

	const setPluginPermission = useCallback(
		(item: PluginAbility, permission: PluginPermission, granted: boolean) => {
			run(`${item.id}:permission:${permission}`, "saving", async () => {
				if (granted) await window.vetta.plugins.grantPermissions(item.slug, [permission]);
				else await window.vetta.plugins.revokePermissions(item.slug, [permission]);
			});
		},
		[run],
	);

	const applyPluginSetup = useCallback(
		(
			item: PluginAbility,
			next: { enabled: boolean; grantedPermissions: PluginPermission[]; grantedCommands: string[] },
		) => {
			return run(`${item.id}:setup`, "applyingSetup", async (setOperation) => {
				setOperation("activating");
				await window.vetta.plugins.applySetup(item.slug, next);
				if (item.setupMode === "update" && item.pendingVersion) {
					await reloadPluginAndConfirm(item);
				}
			});
		},
		[reloadPluginAndConfirm, run],
	);

	const setPluginCommand = useCallback(
		(item: PluginAbility, command: string, granted: boolean) => {
			run(`${item.id}:command:${command}`, "saving", async () => {
				if (granted) await window.vetta.plugins.grantCommands(item.slug, [command]);
				else await window.vetta.plugins.revokeCommands(item.slug, [command]);
			});
		},
		[run],
	);

	const reloadPlugin = useCallback(
		(item: PluginAbility) => {
			run(item.id, "reloading", async () => {
				await reloadPluginAndConfirm(item);
				showToast({
					variant: "success",
					message: i18n.t("abilities:message.reloaded", {
						name: item.title,
						version: item.pendingVersion ?? item.localVersion ?? item.version,
					}),
				});
			});
		},
		[reloadPluginAndConfirm, run],
	);

	const importSkillArchive = useCallback(
		(file: File) => {
			setImporting(true);
			setError(null);
			void file
				.arrayBuffer()
				.then((buffer) => window.vetta.skills.importCustom(buffer))
				.catch((err: unknown) => setError(errorMessage(err)))
				.finally(() => {
					setImporting(false);
					refresh();
				});
		},
		[refresh],
	);

	// 与双击打开、拖入窗口走同一条路：先在舞台上授权，确认后才安装。
	const importPluginArchive = useCallback(
		(file: File) => requestPluginPackageInstall([window.vetta.fs.pathForFile(file)]),
		[requestPluginPackageInstall],
	);

	const sharePlugin = useCallback(async (item: PluginAbility, name: string): Promise<void> => {
		try {
			const { path } = await window.vetta.plugins.exportPackage(item.slug);
			if (!path) return;
			showToast({
				variant: "success",
				message: i18n.t("abilities:message.shared", { name }),
				action: {
					label: i18n.t("abilities:message.sharedReveal"),
					onClick: () => void window.vetta.shell.showItemInFolder(path),
				},
			});
		} catch (reason) {
			showToast({
				variant: "error",
				message: i18n.t("abilities:error.shareFailed", { name, error: ipcErrorMessage(reason) }),
			});
		}
	}, []);

	const dismissPermissionPrompt = useCallback(() => {
		setPermissionPromptSlug(null);
		setPendingPluginSetup(null);
	}, []);
	const promptMcpSetup = useCallback((item: McpAbility) => setSetupPromptId(item.id), []);
	const dismissSetupPrompt = useCallback(() => setSetupPromptId(null), []);

	return {
		busyIds,
		operationById,
		operationProgressById,
		error,
		install,
		updateInBatch,
		openPluginSetup,
		installBundleMembers,
		uninstall,
		toggle,
		makeSwarmSkill,
		setPluginPermission,
		applyPluginSetup,
		setPluginCommand,
		reloadPlugin,
		uninstallMembers,
		importSkillArchive,
		importPluginArchive,
		sharePlugin,
		importing,
		permissionPromptSlug,
		pendingPluginSetup,
		dismissPermissionPrompt,
		setupPromptId,
		promptMcpSetup,
		dismissSetupPrompt,
	};
}
