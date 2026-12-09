import { useTranslation } from "react-i18next";
import { type ActiveActionApproval, useActionApproval } from "../../useActionApproval";
import { ApprovalRawFallback } from "../ApprovalParts";
import { PluginApprovalStage, PluginStageAddressRow } from "./PluginApprovalStage";
import { pluginStageCommonCopy, usePluginStageTarget } from "./usePluginStageTarget";

type Operation = "dev-watch" | "dev-watch-stop";

function parseInput(input: unknown, operation: Operation): { id: string; projectDir?: string } | null {
	if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
	const r = input as Record<string, unknown>;
	if (r.operation !== operation || typeof r.id !== "string") return null;
	return { id: r.id, projectDir: typeof r.projectDir === "string" ? r.projectDir : undefined };
}

/** Hot reload on: the plugin starts loading from its project folder. */
export function PluginsDevWatchApproval(): JSX.Element | null {
	const approval = useActionApproval("plugins.dev-watch");
	if (!approval) return null;
	return <Content key={approval.request.approvalId} approval={approval} operation="dev-watch" />;
}

/** Hot reload off: the plugin goes back to its installed copy. */
export function PluginsDevWatchStopApproval(): JSX.Element | null {
	const approval = useActionApproval("plugins.dev-watch-stop");
	if (!approval) return null;
	return <Content key={approval.request.approvalId} approval={approval} operation="dev-watch-stop" />;
}

function Content({ approval, operation }: { approval: ActiveActionApproval; operation: Operation }): JSX.Element {
	const { t } = useTranslation("common");
	const { request, responding, error, approve, reject } = approval;
	const input = parseInput(request.input, operation);
	const target = usePluginStageTarget(input?.id);
	const start = operation === "dev-watch";
	const key = start ? "devWatch" : "devWatchStop";
	// Stopping names no folder; the running link says which one is being let go.
	const projectDir = input?.projectDir ?? target.plugin?.devWatch?.projectDir;
	return (
		<PluginApprovalStage
			tag={{
				icon: start ? "icon-[solar--bolt-linear]" : "icon-[solar--stop-circle-linear]",
				label: t(`manageApproval.plugins.stage.tags.${key}`),
			}}
			icon={target.icon}
			name={target.name}
			version={target.version}
			detail={target.detail}
			rows={
				projectDir ? (
					<PluginStageAddressRow label={t("manageApproval.plugins.stage.facts.projectDir")} value={projectDir} />
				) : undefined
			}
			facts={target.facts}
			fallback={input ? undefined : <ApprovalRawFallback input={request.input} />}
			copy={{
				...pluginStageCommonCopy(t, request.permission, "manage"),
				title: t(`manageApproval.plugins.stage.titles.${key}`),
				summary: t(`manageApproval.plugins.stage.summaries.${key}`),
				confirm: t(`manageApproval.plugins.stage.confirms.${key}`),
			}}
			responding={responding}
			countdown={approval.countdown.formatted}
			error={error}
			canApprove={Boolean(input)}
			onReject={reject}
			onApprove={() => approve()}
		/>
	);
}
