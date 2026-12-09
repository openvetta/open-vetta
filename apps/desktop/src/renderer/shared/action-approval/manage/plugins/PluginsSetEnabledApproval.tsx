import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getToggleApprovalCopy } from "../../approvalToggleCopy";
import { type ActiveActionApproval, useActionApproval } from "../../useActionApproval";
import { ApprovalRawFallback } from "../ApprovalParts";
import { PluginApprovalStage, PluginStageChoiceRow } from "./PluginApprovalStage";
import { pluginStageCommonCopy, usePluginStageTarget } from "./usePluginStageTarget";

interface Input {
	operation: "set-enabled";
	id: string;
	enabled: boolean;
	approvalUi?: string;
}

function parseInput(input: unknown): Input | null {
	if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
	const r = input as Record<string, unknown>;
	if (r.operation !== "set-enabled" || typeof r.id !== "string" || typeof r.enabled !== "boolean") return null;
	return {
		operation: "set-enabled",
		id: r.id,
		enabled: r.enabled,
		approvalUi: typeof r.approvalUi === "string" ? r.approvalUi : undefined,
	};
}

export function PluginsSetEnabledApproval(): JSX.Element | null {
	const approval = useActionApproval("plugins.set-enabled");
	if (!approval) return null;
	return <Content key={approval.request.approvalId} approval={approval} />;
}

function Content({ approval }: { approval: ActiveActionApproval }): JSX.Element {
	const { t } = useTranslation("common");
	const { request, responding, error, approve, reject } = approval;
	const input = parseInput(request.input);
	// The agent proposes on or off; the user may flip it before confirming.
	const [enabled, setEnabled] = useState(input?.enabled ?? true);
	const target = usePluginStageTarget(input?.id);
	const toggle = getToggleApprovalCopy(t, "plugins", enabled);
	return (
		<PluginApprovalStage
			tag={{
				icon: "icon-[solar--power-linear]",
				label: t(`manageApproval.plugins.stage.tags.${enabled ? "enable" : "disable"}`),
			}}
			icon={target.icon}
			name={target.name}
			version={target.version}
			detail={target.detail}
			rows={
				input ? (
					<PluginStageChoiceRow
						label={t("manageApproval.toggle.willBecome")}
						value={enabled}
						options={[
							{ value: true, label: t("manageApproval.on") },
							{ value: false, label: t("manageApproval.off") },
						]}
						onChange={setEnabled}
					/>
				) : undefined
			}
			facts={target.facts}
			fallback={input ? undefined : <ApprovalRawFallback input={request.input} />}
			copy={{
				...pluginStageCommonCopy(t, request.permission, "manage"),
				title: toggle.title,
				summary: toggle.summary,
				confirm: toggle.confirm,
			}}
			responding={responding}
			countdown={approval.countdown.formatted}
			error={error}
			canApprove={Boolean(input)}
			onReject={reject}
			onApprove={() =>
				input
					? approve({
							operation: "set-enabled",
							id: input.id,
							enabled,
							approvalUi: input.approvalUi ?? "plugins.set-enabled",
						})
					: approve()
			}
		/>
	);
}
