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
		key: "requested" | "afterInstall" | "permissions" | "digest",
		value: string,
		extra?: Pick<PluginInstallStageFact, "mono" | "tone">,
	): PluginInstallStageFact => ({ key, label: t(`manageApproval.plugins.stage.facts.${key}`), value, ...extra });

	const identity = npm
		? { name: npm.packageName, version: npm.resolvedVersion ?? input?.expectedVersion, detail: input?.expectedId }
		: identifyPluginPath(path);
	const facts: PluginInstallStageFact[] = [];
	if (input) {
		if (npm) facts.push(fact("requested", npm.requestedSpec, { mono: true }));
		const enable = input.enable !== false;
		facts.push(
			fact("afterInstall", t(`manageApproval.plugins.stage.${enable ? "enable" : "keepDisabled"}`), {
				tone: enable ? "on" : undefined,
			}),
		);
		if (input.grantedPermissions?.length) facts.push(fact("permissions", input.grantedPermissions.join(", ")));
		if (input.expectedSha256) facts.push(fact("digest", shortDigest(input.expectedSha256), { mono: true }));
	}

	return (
		<PluginInstallApprovalStage
			source={source}
			name={identity.name}
			version={identity.version ?? input?.expectedVersion}
			detail={identity.detail}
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
				edit: t("manageApproval.plugins.stage.edit"),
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
