import { confirmDialogAtom } from "@shared/store/atoms";
import { useSetAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAbilityText } from "../hooks/useAbilityText";
import { initialPluginSetupDraft } from "../lib/plugin-setup-draft";
import { pluginSourceLabelKey } from "../lib/plugin-permission-labels";
import type { AbilitiesModel, PluginAbility } from "../types";
import { PluginSetupStageView } from "./PluginSetupStageView";

function sameSet<T extends string>(a: readonly T[], b: readonly T[]): boolean {
	return a.length === b.length && a.every((value) => b.includes(value));
}

/**
 * 装完立刻弹的启用 + 授权配置舞台：安装本身不启用插件（plugin catalog 的 enabled 默认 false），
 * 权限与命令首装也全未授予。直接关闭时二次确认。
 */
export function PluginInstallSetupDialog({
	item,
	model,
	onClose,
}: {
	item: PluginAbility;
	model: AbilitiesModel;
	onClose: () => void;
}): JSX.Element {
	const { t } = useTranslation("abilities");
	const { t: tCommon } = useTranslation("common");
	const { title } = useAbilityText()(item);
	const confirm = useSetAtom(confirmDialogAtom);
	const isUpdate = item.setupMode === "update";
	const [draft, setDraft] = useState(() =>
		initialPluginSetupDraft(
			item,
			isUpdate
				? {
						enabled: item.enabled,
						grantedPermissions: item.grantedPermissions,
						grantedCommands: item.grantedCommands,
						addedPermissions: item.permissionChanges?.added ?? [],
						addedCommands: item.commandChanges?.added ?? [],
					}
				: undefined,
		),
	);
	const [submitting, setSubmitting] = useState(false);

	const dirty =
		draft.enabled !== item.enabled ||
		!sameSet(draft.grantedPermissions, item.grantedPermissions) ||
		!sameSet(draft.grantedCommands, item.grantedCommands);

	const apply = async (): Promise<void> => {
		setSubmitting(true);
		try {
			await model.applyPluginSetup(item, draft);
			onClose();
		} catch {
			// 操作层已写入错误提示；保留弹窗，用户可以重试或调整权限。
		} finally {
			setSubmitting(false);
		}
	};

	const requestClose = (): void => {
		if (!dirty) {
			onClose();
			return;
		}
		confirm({
			title: t("plugin.setupDiscardTitle"),
			message: t("plugin.setupDiscardMessage"),
			confirmLabel: t("plugin.setupDiscardConfirm"),
			cancelLabel: tCommon("actions.cancel"),
			variant: "danger",
			onConfirm: onClose,
		});
	};

	return (
		<PluginSetupStageView
			identity={{
				icon: item.icon,
				title,
				version: item.plugin?.activeVersion ?? item.version,
				details: item.plugin ? [t(pluginSourceLabelKey(item.plugin.source))] : [],
			}}
			permissions={item.permissions}
			commands={item.commands}
			addedPermissions={item.permissionChanges?.added}
			addedCommands={item.commandChanges?.added}
			removedPermissions={item.permissionChanges?.removed}
			removedCommands={item.commandChanges?.removed}
			draft={draft}
			onDraftChange={setDraft}
			copy={{
				title: t("plugin.setupDialog"),
				description: t(isUpdate ? "plugin.updateSetupDialogHint" : "plugin.setupDialogHint"),
				confirm: tCommon("actions.confirm"),
				submitting: t("operation.applyingSetup"),
			}}
			trustNotice={
				item.communityTrust === "unreviewed" || item.communityTrust === "verified"
					? t(`community.notice.${item.communityTrust}`, { author: item.market?.author || item.author })
					: undefined
			}
			busy={item.busy || submitting}
			submitting={submitting}
			onConfirm={() => void apply()}
			onCancel={requestClose}
		/>
	);
}
