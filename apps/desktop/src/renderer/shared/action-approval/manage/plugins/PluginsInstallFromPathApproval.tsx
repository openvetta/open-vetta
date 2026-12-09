import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatApprovalWhyConfirm } from "../../approvalCopy";
import { type ActiveActionApproval, useActionApproval } from "../../useActionApproval";
import { ApprovalRawFallback } from "../ApprovalParts";
import { PluginInstallApprovalStage, type PluginInstallStageFact } from "./PluginInstallApprovalStage";
import {
	buildInstallFromPathApprovalInput,
	type PluginInstallFromPathApprovalInput,
} from "./plugin-install-approval-input";
import { identifyPluginPath, shortDigest } from "./plugin-install-identity";

function parseInput(input: unknown): PluginInstallFromPathApprovalInput | null {
	if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
	const r = input as Record<string, unknown>;
	if (r.operation !== "install-from-path" || typeof r.path !== "string") return null;
	return r as unknown as PluginInstallFromPathApprovalInput;
}

export function PluginsInstallFromPathApproval(): JSX.Element | null {
	const approval = useActionApproval("plugins.install-from-path");
	if (!approval) return null;
	return <Content key={approval.request.approvalId} approval={approval} />;
}

function Content({ approval }: { approval: ActiveActionApproval }): JSX.Element {
	const { t } = useTranslation("common");
	const { request, responding, error, approve, reject } = approval;
	const input = parseInput(request.input);
	const [path, setPath] = useState(input?.path ?? "");
	const npm =
		input?.source === "npm" &&
		input.npm &&
		typeof input.npm.packageName === "string" &&
		typeof input.npm.requestedSpec === "string"
			? input.npm
			: undefined;
	const operationKey = npm ? "install-from-npm" : "install-from-path";
	const source = npm ? "npm" : "archive";
	const fact = (
		key: "folder" | "requested" | "afterInstall" | "permissions" | "digest",
		value: string,
		wide?: boolean,
	): PluginInstallStageFact => ({
		key,
		label: t(`manageApproval.plugins.stage.facts.${key}`),
		value,
		wide,
	});

	const identity = npm
		? { name: npm.packageName, detail: input?.expectedId }
		: identifyPluginPath(path);
	const facts: PluginInstallStageFact[] = [];
	if (input) {
		if (npm) facts.push(fact("requested", npm.requestedSpec));
		else if (identity.detail) facts.push(fact("folder", identity.detail, true));
		facts.push(
			fact(
				"afterInstall",
				t(`manageApproval.plugins.stage.${input.enable === false ? "keepDisabled" : "enable"}`),
			),
		);
		if (input.grantedPermissions?.length)
			facts.push(fact("permissions", input.grantedPermissions.join(", "), true));
		if (input.expectedSha256) facts.push(fact("digest", shortDigest(input.expectedSha256), true));
	}

	return (
		<PluginInstallApprovalStage
			source={source}
			name={identity.name}
			// npm 卡片的副标题是插件 ID，本地包是所在文件夹（已在事实里整行给出，不再重复）。
			detail={npm ? identity.detail : undefined}
			version={npm?.resolvedVersion ?? input?.expectedVersion}
			field={input && !npm ? { label: t("manageApproval.fields.path"), value: path, onChange: setPath } : undefined}
			facts={facts}
			fallback={input ? undefined : <ApprovalRawFallback input={request.input} />}
			copy={{
				eyebrow: t("manageApproval.plugins.stage.eyebrow"),
				source: t(`manageApproval.plugins.stage.sources.${source}`),
				title: t(`manageApproval.plugins.stage.titles.${source}`),
				summary: t(`manageApproval.plugins.ops.${operationKey}.summary`),
				whyConfirm: formatApprovalWhyConfirm(t, request.permission),
				confirm: t(`manageApproval.plugins.ops.${operationKey}.confirm`),
				reject: t("actionApproval.reject"),
				responding: t("actionApproval.processing"),
			}}
			responding={responding}
			countdown={approval.countdown.formatted}
			error={error}
			canApprove={path.trim().length > 0}
			onReject={reject}
			onApprove={() => (input ? approve(buildInstallFromPathApprovalInput(input, path)) : approve())}
		/>
	);
}
