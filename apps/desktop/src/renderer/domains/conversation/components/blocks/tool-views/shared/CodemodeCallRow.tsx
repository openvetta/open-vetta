import { compactCallArgument } from "@shared/conversation/codemode-runs";
import type { CodemodeCallRecord } from "@vetta/coding-agent/codemode";
import { useTranslation } from "react-i18next";
import { formatDurationCompact } from "./format";
import { parseMcpTool, toolIcon, toolLabel } from "./parse-tool";

function callName(toolName: string): string {
	return toolLabel({ type: "tool_call", toolCallId: "", toolName, args: {}, status: "success" }).name;
}

/**
 * One nested call: tool, its main argument on a single line, then status and duration pinned to the right.
 * The summary opens on expand and is always open for a failure.
 */
export function CodemodeCallRow({ call }: { call: CodemodeCallRecord }): JSX.Element {
	const { t } = useTranslation("chat");
	const failed = call.status === "error";
	const server = parseMcpTool(call.toolName)?.server;
	const argument = compactCallArgument(call.inputPreview);
	return (
		<details className="min-w-0 text-[11px]" open={failed || undefined} data-status={call.status}>
			<summary className="flex min-w-0 cursor-pointer list-none items-baseline gap-2 py-0.5 [&::-webkit-details-marker]:hidden">
				<span
					className={`${toolIcon(call.toolName)} size-3 shrink-0 translate-y-[2px] ${failed ? "text-destructive/70" : "text-emerald-400"}`}
					role="img"
					aria-label={failed ? t("codemodeView.statusError") : t("codemodeView.statusOk")}
				/>
				{server ? <span className="shrink-0 text-muted-foreground/50">{server}</span> : null}
				<span className="shrink-0 font-medium text-foreground/70">{callName(call.toolName)}</span>
				<span className="min-w-0 flex-1 truncate font-mono text-muted-foreground/50" title={call.inputPreview}>
					{argument}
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
