import { Button } from "@vetta-org/ui/button";
import { cn } from "@vetta-org/ui/utils";
import type { JSX } from "react";
import { formatFileSize } from "../knowledge/types";
import { SettingRow, SettingSection, type SettingSectionMeta } from "./SettingChrome";

export type StorageShareKindView = "cleanable" | "yours" | "required";

export interface StorageShareView {
	readonly kind: StorageShareKindView;
	readonly label: string;
	readonly bytes: number;
	readonly items: readonly {
		readonly id: string;
		readonly label: string;
		readonly bytes: number;
		readonly onOpen?: () => void;
	}[];
}

export interface StorageCleanActionView {
	readonly id: string;
	readonly title: string;
	readonly description: string;
	/** 现在就能清理的体积；0 时按钮不可用。 */
	readonly bytes: number;
}

export interface StorageOwnerRowView {
	readonly id: string;
	readonly title: string;
	readonly meta: string;
	readonly bytes: number;
	readonly onOpen?: () => void;
	readonly onReveal: () => void;
	/** 只有能整体删除、且没在运行的对话才有。 */
	readonly onDelete?: () => void;
}

export interface StorageSettingsViewLabels {
	readonly title: string;
	readonly description: string;
	readonly total: string;
	readonly scanning: string;
	readonly rescan: string;
	readonly cleaning: string;
	readonly clean: (size: string) => string;
	readonly nothingToClean: string;
	readonly assistTitle: string;
	readonly assistDescription: string;
	readonly assistAction: string;
	readonly open: string;
	readonly reveal: string;
	readonly delete: string;
	readonly sections: { readonly overview: string; readonly clean: string; readonly largest: string };
	readonly largestDescription: string;
}

export interface StorageSettingsViewProps {
	readonly labels: StorageSettingsViewLabels;
	readonly overviewSection: SettingSectionMeta;
	readonly cleanSection: SettingSectionMeta;
	readonly largestSection: SettingSectionMeta;
	/** null 表示首次扫描还没有结果。 */
	readonly overview: { readonly totalBytes: number; readonly shares: readonly StorageShareView[] } | null;
	readonly cleanActions: readonly StorageCleanActionView[];
	readonly largest: readonly StorageOwnerRowView[];
	readonly scanning: boolean;
	readonly cleaningId: string | null;
	readonly notice: { readonly tone: "info" | "error"; readonly text: string } | null;
	readonly onRescan: () => void;
	readonly onClean: (id: string) => void;
	readonly onAssist: () => void;
}

const SHARE_COLOR: Record<StorageShareKindView, string> = {
	cleanable: "bg-primary",
	yours: "bg-primary/40",
	required: "bg-muted-foreground/30",
};

export function StorageSettingsView({
	labels,
	overviewSection,
	cleanSection,
	largestSection,
	overview,
	cleanActions,
	largest,
	scanning,
	cleaningId,
	notice,
	onRescan,
	onClean,
	onAssist,
}: StorageSettingsViewProps): JSX.Element {
	const busy = scanning || cleaningId !== null;
	return (
		<div className="mx-auto w-full max-w-[680px] px-8 pt-2 pb-8">
			<h1 className="mb-1.5 text-[20px] font-bold text-foreground">{labels.title}</h1>
			<p className="mb-6 text-[13px] text-muted-foreground">{labels.description}</p>

			{notice && (
				<div
					role="status"
					className={cn(
						"mb-4 rounded-lg border px-4 py-2.5 text-[12px]",
						notice.tone === "error"
							? "border-destructive/40 bg-destructive/10 text-destructive"
							: "border-border bg-card text-foreground",
					)}
				>
					{notice.text}
				</div>
			)}

			<SettingSection section={overviewSection} title={labels.sections.overview}>
				<div className="p-4">
					<div className="flex items-center justify-between gap-3">
						<div>
							<div className="text-[12px] text-muted-foreground">{labels.total}</div>
							<div className="text-[20px] font-semibold text-foreground tabular-nums">
								{overview ? formatFileSize(overview.totalBytes) : "—"}
							</div>
						</div>
						<Button variant="field" disabled={busy} onClick={onRescan}>
							<span
								aria-hidden="true"
								className={cn("icon-[solar--refresh-linear] h-3.5 w-3.5", scanning && "animate-spin")}
							/>
							{scanning ? labels.scanning : labels.rescan}
						</Button>
					</div>
					{overview && (
						<>
							<div aria-hidden="true" className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted">
								{overview.shares.map((share) => (
									<div
										key={share.kind}
										className={SHARE_COLOR[share.kind]}
										style={{ width: `${overview.totalBytes > 0 ? (share.bytes / overview.totalBytes) * 100 : 0}%` }}
									/>
								))}
							</div>
							<div className="mt-4 flex flex-col gap-4">
								{overview.shares.map((share) => (
									<StorageShare key={share.kind} share={share} openLabel={labels.open} />
								))}
							</div>
						</>
					)}
				</div>
			</SettingSection>

			<SettingSection section={cleanSection} title={labels.sections.clean}>
				{cleanActions.map((action) => (
					<SettingRow key={action.id} title={action.title} description={action.description}>
						<Button variant="field" disabled={busy || action.bytes === 0} onClick={() => onClean(action.id)}>
							{cleaningId === action.id
								? labels.cleaning
								: action.bytes > 0
									? labels.clean(formatFileSize(action.bytes))
									: labels.nothingToClean}
						</Button>
					</SettingRow>
				))}
				<SettingRow title={labels.assistTitle} description={labels.assistDescription} border={false}>
					<Button variant="primary" onClick={onAssist}>
						{labels.assistAction}
					</Button>
				</SettingRow>
			</SettingSection>

			{largest.length > 0 && (
				<SettingSection section={largestSection} title={labels.sections.largest} description={labels.largestDescription}>
					{largest.map((row, index) => (
						<SettingRow key={row.id} title={row.title} description={row.meta} border={index < largest.length - 1}>
							<div className="flex items-center gap-2">
								<span className="text-[12px] text-muted-foreground tabular-nums">{formatFileSize(row.bytes)}</span>
								{row.onOpen && (
									<Button variant="field" onClick={row.onOpen}>
										{labels.open}
									</Button>
								)}
								<Button variant="field" onClick={row.onReveal}>
									{labels.reveal}
								</Button>
								{row.onDelete && (
									<Button
										variant="ghost"
										size="icon"
										title={labels.delete}
										aria-label={`${labels.delete} ${row.title}`}
										onClick={row.onDelete}
									>
										<span aria-hidden="true" className="icon-[solar--trash-bin-trash-linear] h-4 w-4" />
									</Button>
								)}
							</div>
						</SettingRow>
					))}
				</SettingSection>
			)}
		</div>
	);
}

function StorageShare({ share, openLabel }: { share: StorageShareView; openLabel: string }): JSX.Element {
	return (
		<section aria-label={share.label}>
			<div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
				<span aria-hidden="true" className={cn("h-2.5 w-2.5 rounded-full", SHARE_COLOR[share.kind])} />
				<span className="flex-1">{share.label}</span>
				<span className="tabular-nums">{formatFileSize(share.bytes)}</span>
			</div>
			<ul className="mt-1.5 flex flex-col gap-1 pl-[18px] text-[12px] text-muted-foreground">
				{share.items.map((item) => (
					<li key={item.id} className="flex items-center gap-2">
						<span className="flex-1">{item.label}</span>
						{item.onOpen && (
							<Button variant="link" size="xs" aria-label={`${openLabel} ${item.label}`} onClick={item.onOpen}>
								{openLabel}
							</Button>
						)}
						<span className="tabular-nums">{formatFileSize(item.bytes)}</span>
					</li>
				))}
			</ul>
		</section>
	);
}
