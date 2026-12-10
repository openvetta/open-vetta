import { CODEMODE_TOOL } from "@shared/conversation/codemode-details";
import type { ToolCallBlock } from "@shared/store/atoms";
import { scriptStats } from "@shared/conversation/codemode-runs";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CodemodeCallRow } from "./shared/CodemodeCallRow";
import { getStringArg } from "./shared/parse-tool";

const COLLAPSED_LINES = 8;

/** The model's script: a long one starts collapsed to its first lines. */
function ScriptPreview({ code }: { code: string }): JSX.Element {
	const { t } = useTranslation("chat");
	const [expanded, setExpanded] = useState(false);
	// The caption counts the whole script, not the slice on screen.
	const { lines: total, chars } = scriptStats(code);
	const collapsible = total > COLLAPSED_LINES;
	const shown = collapsible && !expanded ? code.split("\n").slice(0, COLLAPSED_LINES).join("\n") : code;
	return (
		<div>
			<div className="space-y-1.5">
				<div className="flex items-center gap-2 text-[10px] text-muted-foreground/50">
					<span className="font-medium text-muted-foreground/60">{t("codemodeView.script")}</span>
					<span>
						{total} {t("textPreview.lineUnit")} · {chars} {t("textPreview.characterUnit")}
					</span>
				</div>
				<pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/25 p-2 text-[11px] leading-[1.5] text-foreground/70">
					{shown.length > 0 ? shown : t("textPreview.emptyLabel")}
				</pre>
			</div>
			{collapsible ? (
				<button
					type="button"
					className="mt-1 text-[10px] text-muted-foreground/50 hover:text-muted-foreground/80"
					onClick={() => setExpanded((value) => !value)}
				>
					{expanded ? t("codemodeView.collapse") : t("codemodeView.showAll", { count: total })}
				</button>
			) : null}
		</div>
	);
}

/** True when the block carries something this view can draw; otherwise the caller keeps the default result view. */
export function hasCodemodeView(block: ToolCallBlock): boolean {
	return (
		block.toolName === CODEMODE_TOOL &&
		(block.uiDetails?.codemode !== undefined || getStringArg(block.args, "code") !== null)
	);
}

/** codemode card body: the script, the nested calls, what the model received, and why a failed script failed. */
export function CodemodeToolView({ block }: { block: ToolCallBlock }): JSX.Element {
	const { t } = useTranslation("chat");
	const details = block.uiDetails?.codemode;
	const code = getStringArg(block.args, "code");
	const pending = block.status === "pending";
	return (
		<div className="grid grid-cols-[minmax(0,1fr)] gap-3">
			{code !== null ? <ScriptPreview code={code} /> : null}
			{details && details.calls.length > 0 ? (
				<div className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
					<div className="text-[10px] font-medium text-muted-foreground/60">{t("codemodeView.calls")}</div>
					{details.calls.map((call, index) => (
						<CodemodeCallRow key={`${index}-${call.toolName}`} call={call} />
					))}
				</div>
			) : details && !pending ? (
				<div className="text-[11px] text-muted-foreground/50">{t("codemodeView.noCalls")}</div>
			) : null}
			{details?.error ? (
				<div className="text-[11px] text-destructive/70">
					<span className="font-medium">{t(`codemodeView.errorKind.${details.error.kind}`)}</span>
					<span>{`: ${details.error.message}`}</span>
				</div>
			) : null}
			{block.result !== undefined ? (
				<div className="grid gap-1">
					<div className="text-[10px] font-medium text-muted-foreground/60">{t("codemodeView.output")}</div>
					<pre className="max-h-[300px] overflow-auto whitespace-pre-wrap break-words text-[11px] leading-[1.5] text-muted-foreground/60">
						{block.result.trim().length > 0 ? block.result : t("codemodeView.noOutput")}
					</pre>
				</div>
			) : null}
		</div>
	);
}
