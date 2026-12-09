import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { cn } from "@vetta-org/ui/utils";
import { Dialog } from "radix-ui";
import { type ReactNode, useId } from "react";
import { Button } from "../../../components/ui/button";

export type PluginInstallSource = "url" | "archive" | "npm";

const SOURCE_ICONS: Record<PluginInstallSource, string> = {
	url: "icon-[solar--link-minimalistic-linear]",
	archive: "icon-[solar--box-minimalistic-linear]",
	npm: "icon-[mdi--npm]",
};

export interface PluginInstallStageFact {
	key: string;
	label: string;
	value: string;
	/** Spans both columns: paths and digests read badly when wrapped into half a row. */
	wide?: boolean;
}

export interface PluginInstallStageField {
	label: string;
	value: string;
	onChange: (value: string) => void;
}

export interface PluginInstallStageCopy {
	eyebrow: string;
	source: string;
	title: string;
	summary: string;
	whyConfirm: string;
	confirm: string;
	reject: string;
	responding: string;
}

export interface PluginInstallApprovalStageProps {
	source: PluginInstallSource;
	name: string;
	detail?: string;
	version?: string;
	/** The address the agent asked for, editable before confirming. */
	field?: PluginInstallStageField;
	facts: readonly PluginInstallStageFact[];
	/** Replaces the package card when the request could not be read. */
	fallback?: ReactNode;
	copy: PluginInstallStageCopy;
	responding: boolean;
	countdown: string;
	error: string | null;
	canApprove: boolean;
	onApprove: () => void;
	onReject: () => void;
}

/**
 * Plugin install request as a stage: the package card on the left, the decision on the right.
 * The stage stays until the user answers or the request times out; the backdrop and Esc do not
 * dismiss it, because closing without an answer would leave the agent waiting.
 */
export function PluginInstallApprovalStage({
	source,
	name,
	detail,
	version,
	field,
	facts,
	fallback,
	copy,
	responding,
	countdown,
	error,
	canApprove,
	onApprove,
	onReject,
}: PluginInstallApprovalStageProps): JSX.Element {
	const fieldId = useId();
	return (
		<Dialog.Root open>
			<StageDialogContent
				onOpenAutoFocus={(event) => event.preventDefault()}
				artwork={
					<div className="flex w-[min(440px,calc(100vw-64px))] flex-col gap-5">
						{fallback ?? (
							<>
								<div className="relative overflow-hidden rounded-2xl bg-primary/[0.08] p-6 dark:bg-primary/[0.16]">
									<div
										aria-hidden
										className="absolute inset-y-0 right-0 w-2/5 text-primary opacity-[0.14]"
										style={{
											backgroundImage:
												"repeating-linear-gradient(135deg, currentColor 0 2px, transparent 2px 11px)",
										}}
									/>
									<div className="relative flex items-start justify-between gap-4">
										<span className="inline-flex items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-[11px] font-medium text-foreground">
											<span aria-hidden className={cn(SOURCE_ICONS[source], "h-3.5 w-3.5")} />
											{copy.source}
										</span>
										<span
											aria-hidden
											className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
										>
											<span className="icon-[solar--widget-add-linear] h-7 w-7" />
										</span>
									</div>
									<div className="relative mt-9 min-w-0">
										<div
											className="truncate text-[28px] leading-tight font-semibold tracking-tight text-foreground"
											title={name}
										>
											{name || "—"}
										</div>
										{version || detail ? (
											<div className="mt-1.5 flex min-w-0 items-baseline gap-2 text-[13px]">
												{version ? (
													<span className="shrink-0 font-medium tabular-nums text-foreground">v{version}</span>
												) : null}
												{detail ? (
													<span className="truncate text-muted-foreground" title={detail}>
														{detail}
													</span>
												) : null}
											</div>
										) : null}
									</div>
								</div>

								{field ? (
									<div className="flex flex-col gap-2">
										<label htmlFor={fieldId} className="text-[12px] text-muted-foreground">
											{field.label}
										</label>
										<div className="flex h-11 items-center gap-2.5 rounded-full bg-muted px-4 focus-within:ring-2 focus-within:ring-ring dark:bg-card">
											<span aria-hidden className={cn(SOURCE_ICONS[source], "h-4 w-4 shrink-0 text-muted-foreground")} />
											<input
												id={fieldId}
												value={field.value}
												onChange={(event) => field.onChange(event.target.value)}
												spellCheck={false}
												className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none"
											/>
										</div>
									</div>
								) : null}

								{facts.length > 0 ? (
									<dl className="grid grid-cols-2 gap-2">
										{facts.map((fact) => (
											<div
												key={fact.key}
												className={cn(
													"flex min-w-0 flex-col gap-1.5 rounded-xl bg-muted px-4 py-3 dark:bg-card",
													fact.wide && "col-span-2",
												)}
											>
												<dt className="text-[12px] text-muted-foreground">{fact.label}</dt>
												<dd className="truncate text-[13px] font-medium text-foreground" title={fact.value}>
													{fact.value}
												</dd>
											</div>
										))}
									</dl>
								) : null}
							</>
						)}
					</div>
				}
			>
				<div className="text-[11px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
					{copy.eyebrow}
				</div>
				<Dialog.Title className="mt-2 text-[20px] font-semibold text-foreground">{copy.title}</Dialog.Title>
				<Dialog.Description className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
					{copy.summary}
				</Dialog.Description>
				<p className="mt-4 flex gap-2 text-[12px] leading-relaxed text-muted-foreground">
					<span aria-hidden className="icon-[solar--shield-check-linear] mt-0.5 h-3.5 w-3.5 shrink-0" />
					{copy.whyConfirm}
				</p>
				{error ? (
					<p role="alert" className="mt-4 text-[12px] leading-relaxed text-destructive">
						{error}
					</p>
				) : null}
				<Button variant="primary" className="mt-7 w-full" disabled={responding || !canApprove} onClick={onApprove}>
					{responding ? copy.responding : copy.confirm}
				</Button>
				<Button variant="ghost" size="sm" className="mt-2 w-full" disabled={responding} onClick={onReject}>
					{copy.reject}
					{countdown ? <span className="tabular-nums opacity-70">{countdown}</span> : null}
				</Button>
			</StageDialogContent>
		</Dialog.Root>
	);
}
