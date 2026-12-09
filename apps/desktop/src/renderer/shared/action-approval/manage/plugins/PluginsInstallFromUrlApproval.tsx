import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatApprovalWhyConfirm } from "../../approvalCopy";
import { type ActiveActionApproval, useActionApproval } from "../../useActionApproval";
import { ApprovalRawFallback } from "../ApprovalParts";
import { PluginInstallApprovalStage, type PluginInstallStageFact } from "./PluginInstallApprovalStage";
import { identifyPluginUrl } from "./plugin-install-identity";

interface InputData {
	operation: "install-from-url";
	url: string;
	approvalUi?: string;
}

function parseInput(input: unknown): InputData | null {
	if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
	const r = input as Record<string, unknown>;
	if (r.operation !== "install-from-url" || typeof r.url !== "string") return null;
	return r as unknown as InputData;
}

export function PluginsInstallFromUrlApproval(): JSX.Element | null {
	const approval = useActionApproval("plugins.install-from-url");
	if (!approval) return null;
	return <Content key={approval.request.approvalId} approval={approval} />;
}

function protocolOf(url: string): string | undefined {
	try {
		return new URL(url.trim()).protocol.replace(/:$/, "").toUpperCase();
	} catch {
		return undefined;
	}
}

function Content({ approval }: { approval: ActiveActionApproval }): JSX.Element {
	const { t } = useTranslation("common");
	const { request, responding, error, approve, reject } = approval;
	const input = parseInput(request.input);
	const [url, setUrl] = useState(input?.url ?? "");
	const identity = identifyPluginUrl(url);
	const protocol = protocolOf(url);
	const facts: PluginInstallStageFact[] = protocol
		? [
				{
					key: "protocol",
					label: t("manageApproval.plugins.stage.facts.protocol"),
					value: protocol,
					tone: protocol === "HTTPS" ? undefined : "warn",
				},
			]
		: [];
	return (
		<PluginInstallApprovalStage
			source="url"
			name={identity.name}
			version={identity.version}
			detail={identity.detail}
			field={input ? { label: t("manageApproval.fields.url"), value: url, onChange: setUrl } : undefined}
			facts={facts}
			fallback={input ? undefined : <ApprovalRawFallback input={request.input} />}
			copy={{
				eyebrow: t("manageApproval.plugins.stage.eyebrow"),
				source: t("manageApproval.plugins.stage.sources.url"),
				title: t("manageApproval.plugins.stage.titles.url"),
				summary: t("manageApproval.plugins.ops.install-from-url.summary"),
				whyConfirm: formatApprovalWhyConfirm(t, request.permission),
				confirm: t("manageApproval.plugins.ops.install-from-url.confirm"),
				reject: t("actionApproval.reject"),
				responding: t("actionApproval.processing"),
				edit: t("manageApproval.plugins.stage.edit"),
			}}
			responding={responding}
			countdown={approval.countdown.formatted}
			error={error}
			canApprove={url.trim().length > 0}
			onReject={reject}
			onApprove={() =>
				input
					? approve({
							operation: "install-from-url",
							url: url.trim(),
							approvalUi: input.approvalUi ?? "plugins.install-from-url",
						})
					: approve()
			}
		/>
	);
}
