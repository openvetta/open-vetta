import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { cn } from "@vetta-org/ui/utils";
import { Dialog } from "radix-ui";
import { type ReactNode, useState } from "react";
import { Button } from "../../../components/ui/button";
import { splitAddressTail } from "./plugin-install-identity";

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
	/** Digests and versions line up better in a fixed-width face. */
	mono?: boolean;
	/** `on` marks a state that takes effect, `warn` one worth a second look (plain HTTP). */
	tone?: "on" | "warn";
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
	edit: string;
}

export interface PluginInstallApprovalStageProps {
	source: PluginInstallSource;
	name: string;
	version?: string;
	detail?: string;
	/** The address the agent asked for, editable before confirming; listed first. */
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

const STRIPES = "repeating-linear-gradient(135deg, currentColor 0 1.5px, transparent 1.5px 9px)";
const ROW = "grid grid-cols-[88px_minmax(0,1fr)] items-center gap-4 min-h-7";

/**
 * Plugin install request as a stage: one package card on the left, the decision on the right.
 * The stage stays until the user answers or the request times out; the backdrop and Esc do not
 * dismiss it, because closing without an answer would leave the agent waiting.
 */
export function PluginInstallApprovalStage({
	source,
	name,
	version,
	detail,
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
	return (
		<Dialog.Root open>
			<StageDialogContent
				onOpenAutoFocus={(event) => event.preventDefault()}
				artwork={
					<div className="w-[min(460px,calc(100vw-64px))]">
						{fallback ?? (
							<div className="overflow-hidden rounded-[22px] bg-muted dark:bg-white/[0.05]">
								<div className="relative px-7 pt-7 pb-8">
									<div
										aria-hidden
										className="absolute inset-0 text-foreground opacity-[0.045] dark:opacity-[0.07]"
										style={{ backgroundImage: STRIPES }}
									/>
									<div className="relative flex items-center justify-between gap-4">
										<span
											aria-hidden
											className="flex h-11 w-11 items-center justify-center rounded-xl bg-foreground text-background"
										>
											<span className="icon-[solar--widget-add-linear] h-6 w-6" />
										</span>
										<span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
											<span aria-hidden className={cn(SOURCE_ICONS[source], "h-3.5 w-3.5")} />
											{copy.source}
										</span>
									</div>
									<div
										className="relative mt-12 truncate text-[30px] leading-tight font-semibold tracking-tight text-foreground"
										title={name}
									>
										{name || "—"}
									</div>
									{version || detail ? (
										<div className="relative mt-2.5 flex min-w-0 items-center gap-2.5 text-[13px]">
											{version ? (
												<span className="shrink-0 rounded-md bg-background/80 px-1.5 py-0.5 font-mono text-[12px] font-medium text-foreground">
													v{version}
												</span>
											) : null}
											{detail ? (
												<span className="truncate text-muted-foreground" title={detail}>
													{detail}
												</span>
											) : null}
										</div>
									) : null}
								</div>
								<dl className="flex flex-col gap-2.5 px-7 pt-5 pb-6 text-[13px]">
									{field ? <EditableAddress field={field} editLabel={copy.edit} /> : null}
									{facts.map((fact) => (
										<div key={fact.key} className={ROW}>
											<dt className="text-muted-foreground">{fact.label}</dt>
											<dd
												className={cn(
													"flex min-w-0 items-center gap-2 font-medium text-foreground",
													fact.mono && "font-mono text-[12px]",
													fact.tone === "warn" && "text-amber-600 dark:text-amber-400",
												)}
												title={fact.value}
											>
												{fact.tone ? (
													<span
														aria-hidden
														className={cn(
															"h-1.5 w-1.5 shrink-0 rounded-full",
															fact.tone === "on" ? "bg-emerald-500" : "bg-amber-500",
														)}
													/>
												) : null}
												<span className="truncate">{fact.value}</span>
											</dd>
										</div>
									))}
								</dl>
							</div>
						)}
					</div>
				}
			>
				<div className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
					{copy.eyebrow}
				</div>
				<Dialog.Title className="mt-2 text-[20px] font-semibold text-foreground">{copy.title}</Dialog.Title>
				<Dialog.Description className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
					{copy.summary}
				</Dialog.Description>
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
					{countdown ? <span className="tabular-nums opacity-60">{countdown}</span> : null}
				</Button>
				<p className="mt-5 text-[11px] leading-relaxed text-muted-foreground/80">{copy.whyConfirm}</p>
			</StageDialogContent>
		</Dialog.Root>
	);
}

/** Reads as a plain row; the pencil turns it into an input so a wrong address can be fixed in place. */
function EditableAddress({ field, editLabel }: { field: PluginInstallStageField; editLabel: string }) {
	const [editing, setEditing] = useState(false);
	const [head, tail] = splitAddressTail(field.value);
	return (
		<div className={ROW}>
			<dt className="text-muted-foreground">{field.label}</dt>
			<dd className="flex min-w-0 items-center gap-2">
				{editing ? (
					<input
						// biome-ignore lint/a11y/noAutofocus: the user just asked to edit this field.
						autoFocus
						aria-label={field.label}
						value={field.value}
						onChange={(event) => field.onChange(event.target.value)}
						onBlur={() => setEditing(false)}
						onKeyDown={(event) => {
							if (event.key === "Enter") setEditing(false);
						}}
						spellCheck={false}
						className="h-8 min-w-0 flex-1 rounded-lg bg-background px-2.5 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
					/>
				) : (
					<>
						<span className="flex min-w-0 flex-1 font-medium text-foreground" title={field.value}>
							<span className="truncate text-muted-foreground">{head}</span>
							<span className="max-w-full shrink-0 truncate">{tail || "—"}</span>
						</span>
						<button
							type="button"
							aria-label={editLabel}
							title={editLabel}
							onClick={() => setEditing(true)}
							className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
						>
							<span aria-hidden className="icon-[solar--pen-2-linear] h-3.5 w-3.5" />
						</button>
					</>
				)}
			</dd>
		</div>
	);
}
