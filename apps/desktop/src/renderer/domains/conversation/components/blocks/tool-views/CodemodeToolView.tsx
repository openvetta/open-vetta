import { CODEMODE_TOOL } from "@shared/conversation/codemode-details";
import type { ToolCallBlock } from "@shared/store/atoms";
import type { CodemodeCallRecord } from "@vetta/coding-agent/codemode";
import { WriteContentView as ThemeWriteContentView } from "@vetta-org/theme-ui/chat/WriteContentView";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDurationCompact, lineCount } from "./shared/format";
import { getStringArg, parseMcpTool, toolIcon, toolLabel } from "./shared/parse-tool";

const COLLAPSED_LINES = 8;

function callName(toolName: string): string {
	return toolLabel({ type: "tool_call", toolCallId: "", toolName, args: {}, status: "success" }).name;
}

/** The model's script: a long one starts collapsed to its first lines. */
function ScriptPreview({ code }: { code: string }): JSX.Element {
	const { t } = useTranslation("chat");
	const [expanded, setExpanded] = useState(false);
	const total = lineCount(code);
	const collapsible = total > COLLAPSED_LINES;
	const shown = collapsible && !expanded ? code.split("\n").slice(0, COLLAPSED_LINES).join("\n") : code;
	return (
		<div>
			<ThemeWriteContentView
				content={shown}
				label={t("codemodeView.script")}
				labels={{
					characterUnit: t("textPreview.characterUnit"),
					emptyLabel: t("textPreview.emptyLabel"),
					lineUnit: t("textPreview.lineUnit"),
				}}
			/>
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

/** One nested call: tool, input preview and duration on the row; the summary opens on expand and is always open for a failure. */
function CallRow({ call }: { call: CodemodeCallRecord }): JSX.Element {
	const { t } = useTranslation("chat");
	const failed = call.status === "error";
	const server = parseMcpTool(call.toolName)?.server;
	return (
		<details className="text-[11px]" open={failed || undefined} data-status={call.status}>
			<summary className="flex cursor-pointer list-none items-baseline gap-2 py-0.5 [&::-webkit-details-marker]:hidden">
				<span
					className={`${toolIcon(call.toolName)} size-3 shrink-0 translate-y-[2px] ${failed ? "text-destructive/70" : "text-emerald-400"}`}
					role="img"
					aria-label={failed ? t("codemodeView.statusError") : t("codemodeView.statusOk")}
				/>
				{server ? <span className="text-muted-foreground/50">{server}</span> : null}
				<span className="font-medium text-foreground/70">{callName(call.toolName)}</span>
				<span className="min-w-0 flex-1 truncate font-mono text-muted-foreground/50" title={call.inputPreview}>
					{call.inputPreview}
				</span>
				<span className="shrink-0 tabular-nums text-muted-foreground/40">{formatDurationCompact(call.durationMs)}</span>
			</summary>
			{call.summary ? (
				<pre
					className={`ml-5 max-h-[200px] overflow-auto whitespace-pre-wrap break-words pb-1 text-[11px] leading-[1.5] ${failed ? "text-destructive/70" : "text-muted-foreground/60"}`}
				>
					{call.summary}
				</pre>
			) : null}
		</details>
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
		<div className="grid gap-3">
			{code !== null ? <ScriptPreview code={code} /> : null}
			{details && details.calls.length > 0 ? (
				<div className="grid gap-0.5">
					<div className="text-[10px] font-medium text-muted-foreground/60">{t("codemodeView.calls")}</div>
					{details.calls.map((call, index) => (
						<CallRow key={`${index}-${call.toolName}`} call={call} />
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
