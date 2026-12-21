import type { SwarmSkillDocument, SwarmSkillWritePreview } from "@preload/api";
import { swarmSkillBee } from "@shared/lib/swarm-skill-bee";
import { type DiffLineView, DiffPreviewView } from "@vetta-org/theme-ui/chat/EditDiffView";
import { PixelBee, swarmWorkerColor } from "@vetta-org/theme-ui/swarm";
import { useEffect, useState } from "react";
import { type ActiveActionApproval, useActionApproval } from "../../useActionApproval";
import { ApprovalRawFallback, ApprovalWarningCard } from "../ApprovalParts";
import { useManageApprovalFrame } from "../useManageApprovalShell";
import { diffSkillLines } from "./swarm-skill-diff";

/**
 * 蜂巢技能的写入审批（docs/swarm/swarm-skills.md）：新建给完整 SKILL.md，修改给与现有文件的差异，
 * 删除给名字与说明。文件内容由主进程按真正要写的那份渲染（previewSwarmWrite），审批看到的就是落盘的。
 */

type ManageInput =
	| { operation: "create"; name: string; description: string; color?: number; body: string }
	| { operation: "update"; name: string; description?: string; color?: number; body?: string }
	| { operation: "delete"; name: string };

function parseInput(input: unknown): ManageInput | null {
	if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
	const r = input as Record<string, unknown>;
	if (typeof r.name !== "string") return null;
	if (r.operation === "create" && typeof r.description === "string" && typeof r.body === "string") {
		return r as unknown as ManageInput;
	}
	if (r.operation === "update" || r.operation === "delete") return r as unknown as ManageInput;
	return null;
}

type Loaded<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "failed"; message: string };

/** 每个审批只读一次：外层按 approvalId 给了 key，换一个审批就是新组件。 */
function useLoaded<T>(load: () => Promise<T>): Loaded<T> {
	const [state, setState] = useState<Loaded<T>>({ status: "loading" });
	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在挂载时读一次
	useEffect(() => {
		let alive = true;
		load().then(
			(value) => {
				if (alive) setState({ status: "ready", value });
			},
			(error: unknown) => {
				if (alive) setState({ status: "failed", message: error instanceof Error ? error.message : String(error) });
			},
		);
		return () => {
			alive = false;
		};
	}, []);
	return state;
}

function SkillHeader({
	name,
	description,
	bee,
}: {
	name: string;
	description?: string;
	bee: { kind: "queen" | "worker"; color: string };
}): JSX.Element {
	return (
		<div className="flex items-start gap-3 py-1">
			<PixelBee kind={bee.kind} color={bee.color} size={28} />
			<div className="min-w-0 flex-1">
				<div className="truncate font-mono text-[12px] font-semibold text-foreground">/{name}</div>
				{description ? <div className="mt-0.5 text-[11.5px] text-muted-foreground">{description}</div> : null}
			</div>
		</div>
	);
}

function FilePreview({ content }: { content: string }): JSX.Element {
	return (
		<pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/25 px-3 py-2 font-mono text-[11px] leading-[1.5] text-foreground/80">
			{content}
		</pre>
	);
}

const DIFF_ROW_CLASS: Record<DiffLineView["kind"], string> = {
	added: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
	removed: "bg-red-500/10 text-red-700 dark:text-red-300",
	context: "text-foreground/70",
	meta: "text-muted-foreground/45",
};
const DIFF_MARKER_CLASS: Record<DiffLineView["kind"], string> = {
	added: "text-emerald-600 dark:text-emerald-400",
	removed: "text-red-600 dark:text-red-400",
	context: "text-muted-foreground/35",
	meta: "text-muted-foreground/35",
};

function FileDiff({ before, after, netLabel }: { before: string; after: string; netLabel: (net: number) => string }): JSX.Element {
	const lines = diffSkillLines(before, after);
	const added = lines.filter((line) => line.kind === "added").length;
	const removed = lines.filter((line) => line.kind === "removed").length;
	const views: DiffLineView[] = lines.map((line) => {
		const marker = line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " ";
		return {
			text: `${marker}${line.text}`,
			kind: line.kind,
			marker,
			content: line.text,
			rowClass: DIFF_ROW_CLASS[line.kind],
			markerClass: DIFF_MARKER_CLASS[line.kind],
		};
	});
	return <DiffPreviewView lines={views} statsAdded={added} statsRemoved={removed} netLabel={netLabel(added - removed)} />;
}

function LoadingOrFailure({ state }: { state: Loaded<unknown> }): JSX.Element | null {
	const { t } = useManageApprovalFrame();
	if (state.status === "loading") {
		return <div className="py-2 text-[11.5px] text-muted-foreground">{t("manageApproval.swarmSkills.loading")}</div>;
	}
	if (state.status === "failed") {
		return (
			<ApprovalWarningCard>{t("manageApproval.swarmSkills.previewFailed", { message: state.message })}</ApprovalWarningCard>
		);
	}
	return null;
}

function SwarmSkillWriteApprovalContent({
	approval,
	input,
}: {
	approval: ActiveActionApproval;
	input: Extract<ManageInput, { operation: "create" | "update" }>;
}): JSX.Element {
	const { Frame, t, frameLabels } = useManageApprovalFrame();
	const { request, responding, error, approve, reject } = approval;
	const preview = useLoaded<SwarmSkillWritePreview>(() => window.vetta.skills.previewSwarmWrite(input));
	const op = input.operation;
	const icon = op === "create" ? "icon-[mdi--file-document-plus-outline]" : "icon-[mdi--file-document-edit-outline]";

	return (
		<Frame
			presentation="dialog"
			title={t(`manageApproval.swarmSkills.ops.${op}.title`)}
			summary={t(`manageApproval.swarmSkills.ops.${op}.summary`)}
			icon={icon}
			badge={t(`manageApproval.swarmSkills.ops.${op}.badge`)}
			labels={frameLabels(request.permission, t(`manageApproval.swarmSkills.ops.${op}.confirm`))}
			responding={responding}
			countdown={approval.countdown.formatted}
			error={error}
			onReject={reject}
			onApprove={() => approve()}
			canApprove={preview.status === "ready"}
		>
			{preview.status === "ready" ? (
				<>
					<SkillHeader
						name={input.name}
						description={input.description}
						bee={{ kind: "worker", color: swarmWorkerColor(preview.value.color) }}
					/>
					{preview.value.before === null ? (
						<FilePreview content={preview.value.after} />
					) : (
						<FileDiff
							before={preview.value.before}
							after={preview.value.after}
							netLabel={(net) => t("manageApproval.swarmSkills.netChange", { net: net > 0 ? `+${net}` : `${net}` })}
						/>
					)}
				</>
			) : (
				<LoadingOrFailure state={preview} />
			)}
		</Frame>
	);
}

function SwarmSkillDeleteApprovalContent({
	approval,
	name,
}: {
	approval: ActiveActionApproval;
	name: string;
}): JSX.Element {
	const { Frame, t, frameLabels } = useManageApprovalFrame();
	const { request, responding, error, approve, reject } = approval;
	const skill = useLoaded<SwarmSkillDocument | null>(() => window.vetta.skills.readSwarm(name));
	const document = skill.status === "ready" ? skill.value : null;
	const bee = document ? swarmSkillBee({ source: document.builtin ? "builtin" : "user", swarm: document }) : null;

	return (
		<Frame
			presentation="dialog"
			title={t("manageApproval.swarmSkills.ops.delete.title")}
			summary={t("manageApproval.swarmSkills.ops.delete.summary")}
			icon="icon-[mdi--trash-can-outline]"
			badge={t("manageApproval.swarmSkills.ops.delete.badge")}
			destructive
			labels={frameLabels(request.permission, t("manageApproval.swarmSkills.ops.delete.confirm"))}
			responding={responding}
			countdown={approval.countdown.formatted}
			error={error}
			onReject={reject}
			onApprove={() => approve()}
			canApprove={document !== null && !document.builtin}
		>
			{document && bee ? (
				<>
					<SkillHeader name={document.name} description={document.description} bee={bee} />
					<ApprovalWarningCard>{t("manageApproval.swarmSkills.ops.delete.warning")}</ApprovalWarningCard>
				</>
			) : skill.status === "ready" ? (
				<ApprovalWarningCard>{t("manageApproval.swarmSkills.notFound", { name })}</ApprovalWarningCard>
			) : (
				<LoadingOrFailure state={skill} />
			)}
		</Frame>
	);
}

function useSwarmSkillApproval(presentation: string): { approval: ActiveActionApproval; input: ManageInput | null } | null {
	const approval = useActionApproval(presentation);
	return approval ? { approval, input: parseInput(approval.request.input) } : null;
}

function RawFallbackFrame({ approval }: { approval: ActiveActionApproval }): JSX.Element {
	const { Frame, t, frameLabels } = useManageApprovalFrame();
	const { request, responding, error, reject } = approval;
	return (
		<Frame
			presentation="dialog"
			title={t("manageApproval.fallbackTitle")}
			summary=""
			icon="icon-[mdi--file-document-outline]"
			badge={t("manageApproval.fallbackBadge")}
			labels={frameLabels(request.permission, t("manageApproval.fallbackConfirm"))}
			responding={responding}
			countdown={approval.countdown.formatted}
			error={error}
			onReject={reject}
			onApprove={() => undefined}
			canApprove={false}
		>
			<ApprovalRawFallback input={request.input} />
		</Frame>
	);
}

function SwarmSkillWriteApproval({ presentation }: { presentation: string }): JSX.Element | null {
	const active = useSwarmSkillApproval(presentation);
	if (!active) return null;
	const { approval, input } = active;
	const key = approval.request.approvalId;
	if (input?.operation === "create" || input?.operation === "update") {
		return <SwarmSkillWriteApprovalContent key={key} approval={approval} input={input} />;
	}
	if (input?.operation === "delete") return <SwarmSkillDeleteApprovalContent key={key} approval={approval} name={input.name} />;
	return <RawFallbackFrame key={key} approval={approval} />;
}

export function SwarmSkillCreateApproval(): JSX.Element | null {
	return <SwarmSkillWriteApproval presentation="swarm-skills.create" />;
}

export function SwarmSkillUpdateApproval(): JSX.Element | null {
	return <SwarmSkillWriteApproval presentation="swarm-skills.update" />;
}

export function SwarmSkillDeleteApproval(): JSX.Element | null {
	return <SwarmSkillWriteApproval presentation="swarm-skills.delete" />;
}
