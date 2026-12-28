import { cn } from "@vetta-org/ui";
import type { JSX } from "react";
import { settingRowDividerClass } from "../settings/SettingChrome";

/** skipped / missed 是「未执行」：前者因上次仍在运行，后者因应用未运行或系统休眠。 */
export type ExecutionHistoryStatus = "success" | "failed" | "running" | "aborted" | "skipped" | "missed";

export interface ExecutionHistoryRecordView {
	readonly durationLabel: string | null;
	readonly error: string | undefined;
	readonly id: string;
	readonly hasDetails?: boolean;
	readonly hasSession: boolean;
	readonly preview: string;
	readonly startedAtLabel: string;
	readonly status: ExecutionHistoryStatus;
	readonly statusLabel: string;
}

export interface ExecutionHistoryViewLabels {
	readonly empty: string;
	readonly refresh: string;
	readonly title: string;
}

export interface ExecutionHistoryViewProps {
	readonly embedded?: boolean;
	readonly isLoading: boolean;
	readonly labels: ExecutionHistoryViewLabels;
	readonly records: readonly ExecutionHistoryRecordView[];
	readonly onOpenRecord: (recordId: string) => void;
	readonly onRefresh: () => void;
}

export function ExecutionHistoryView({
	embedded = false,
	isLoading,
	labels,
	records,
	onOpenRecord,
	onRefresh,
}: ExecutionHistoryViewProps): JSX.Element {
	const body = (
		<>
			{isLoading ? (
				<div className="flex items-center justify-center py-10">
					<span className="icon-[mdi--loading] animate-spin text-lg text-muted-foreground/50" />
				</div>
			) : records.length === 0 ? (
				<div className="flex flex-col items-center justify-center gap-1 py-10 text-muted-foreground/50">
					<span className="icon-[mdi--inbox-outline] text-2xl" />
					<p className="text-xs">{labels.empty}</p>
				</div>
			) : (
				<div>
					{records.map((record) => (
						<div
							key={record.id}
							onClick={() => onOpenRecord(record.id)}
							className={cn(
								"group relative flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-accent/50",
								settingRowDividerClass,
							)}
						>
							<StatusDot status={record.status} />

							<div className="min-w-0 flex-1">
								<div className="flex items-center gap-2">
									<span className="text-sm text-foreground">{record.startedAtLabel}</span>
									<StatusBadge status={record.status} label={record.statusLabel} />
									{record.durationLabel && (
										<span className="text-xs text-muted-foreground/50">{record.durationLabel}</span>
									)}
								</div>
								{record.preview && (
									<p
										title={record.preview}
										className={`mt-0.5 truncate text-xs ${record.error ? "text-destructive" : "text-muted-foreground/50"}`}
									>
										{record.preview}
									</p>
								)}
							</div>

							{(record.hasSession || record.hasDetails) && (
								<span className="icon-[mdi--chevron-right] text-[16px] text-muted-foreground/50 opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
							)}
						</div>
					))}
				</div>
			)}
		</>
	);

	if (embedded) {
		return (
			<div className="flex min-h-0 flex-1 flex-col">
				<ExecutionHistoryHeader
					count={records.length}
					labels={labels}
					onRefresh={onRefresh}
				/>
				<div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
			</div>
		);
	}

	return (
		<section>
			{/* 与设置页分组一致：标题在卡片外，卡片无边框。 */}
			<div className="mb-3 flex items-center justify-between gap-2 px-4">
				<h2 className="text-[13px] font-medium text-foreground">{labels.title}</h2>
				<RefreshButton label={labels.refresh} onRefresh={onRefresh} />
			</div>
			<div className="max-h-72 overflow-y-auto rounded-xl bg-card">{body}</div>
		</section>
	);
}

function ExecutionHistoryHeader({
	count,
	labels,
	onRefresh,
}: {
	readonly count: number;
	readonly labels: ExecutionHistoryViewLabels;
	readonly onRefresh: () => void;
}): JSX.Element {
	return (
		<div className="flex items-center gap-2 border-b border-border/60 px-4 py-2.5">
			<span className="icon-[mdi--history] text-sm text-muted-foreground/50" />
			<span className="text-[13px] font-medium text-foreground">{labels.title}</span>
			<span className="text-[11px] text-muted-foreground/40">{count}</span>
			<div className="flex-1" />
			<RefreshButton label={labels.refresh} onRefresh={onRefresh} />
		</div>
	);
}

function RefreshButton({ label, onRefresh }: { readonly label: string; readonly onRefresh: () => void }): JSX.Element {
	return (
		<button
			type="button"
			onClick={onRefresh}
			title={label}
			className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground/50 transition-colors duration-150 hover:bg-accent hover:text-muted-foreground active:scale-90"
		>
			<span className="icon-[mdi--refresh] text-sm" />
		</button>
	);
}

function StatusDot({ status }: { readonly status: ExecutionHistoryStatus }): JSX.Element {
	const colors: Record<ExecutionHistoryStatus, string> = {
		success: "bg-emerald-500",
		failed: "bg-destructive",
		running: "bg-primary",
		aborted: "bg-amber-500",
		skipped: "bg-muted-foreground/40",
		missed: "bg-muted-foreground/40",
	};
	return (
		<div className="relative flex h-2 w-2 shrink-0">
			<span className={`relative inline-flex h-2 w-2 rounded-full ${colors[status]}`} />
		</div>
	);
}

function StatusBadge({
	status,
	label,
}: {
	readonly status: ExecutionHistoryStatus;
	readonly label: string;
}): JSX.Element {
	const styles: Record<ExecutionHistoryStatus, string> = {
		success: "text-emerald-400 bg-emerald-500/15",
		failed: "text-destructive bg-destructive/10",
		running: "text-primary bg-primary/10",
		aborted: "text-amber-400 bg-amber-500/15",
		skipped: "text-muted-foreground bg-muted",
		missed: "text-muted-foreground bg-muted",
	};
	return (
		<span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${styles[status]}`}>
			{label}
		</span>
	);
}
