import { Button } from "@vetta-org/ui/button";
import { cn } from "@vetta-org/ui/utils";
import { type JSX, type ReactNode, useState } from "react";
import { formatFileSize } from "../knowledge/types";
import { SettingHeading, type SettingSectionMeta } from "./SettingChrome";
import { StorageCylinder, type StorageCylinderSegment } from "./StorageCylinder";

export type StorageShareKindView = "required" | "yours" | "cleanable";

export interface StorageShareItemView {
	readonly id: string;
	readonly label: string;
	readonly bytes: number;
	readonly onOpen?: () => void;
}

export interface StorageShareView {
	readonly kind: StorageShareKindView;
	readonly label: string;
	readonly bytes: number;
	readonly items: readonly StorageShareItemView[];
}

export interface StorageCleanActionView {
	/** 与「可以清理」分段里的条目同 id，圆柱与清单靠它互相高亮。 */
	readonly id: string;
	readonly title: string;
	readonly description: string;
	/** 现在就能清理的体积；0 时不可勾选。 */
	readonly bytes: number;
	/** 有内容但正在使用，现在清不了。 */
	readonly blocked: boolean;
	readonly selected: boolean;
}

export interface StorageOwnerRowView {
	readonly id: string;
	readonly kind: "conversations" | "projects";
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
	readonly cleanEmpty: string;
	readonly inUse: string;
	readonly nothingToClean: string;
	/** 勾选后的预告：清理后还占多少。 */
	readonly afterClean: (size: string) => string;
	readonly selectHint: string;
	/** 总占用下的一句话：其中多少可以清理。 */
	readonly cleanableHint: (size: string) => string;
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
	/** null 表示首次扫描还没有结果。capacityBytes 是圆柱整根代表的体积，清理后大于 totalBytes。 */
	readonly overview: {
		readonly totalBytes: number;
		readonly capacityBytes: number;
		readonly shares: readonly StorageShareView[];
	} | null;
	readonly cleanActions: readonly StorageCleanActionView[];
	/** 需要 Vetta 判断才能清理的体积说明；没有时不显示。 */
	readonly assistPotential: string | null;
	readonly largest: readonly StorageOwnerRowView[];
	readonly scanning: boolean;
	readonly cleaning: boolean;
	/** 上一次清理的结果，显示在清理按钮旁。 */
	readonly cleanResult: string | null;
	readonly error: string | null;
	readonly onRescan: () => void;
	readonly onToggleClean: (id: string, selected: boolean) => void;
	readonly onClean: () => void;
	readonly onAssist: () => void;
}

/** 你的内容每类一个色相；运行所需是中性灰，可以清理单独一个暖色，一眼能分出三大类。 */
const CONTENT_COLORS: Record<string, string> = {
	conversations: "var(--context-segment-1)",
	projects: "var(--context-segment-2)",
	knowledge: "var(--context-segment-3)",
};
const REQUIRED_COLOR = "color-mix(in srgb, var(--muted-foreground) 55%, var(--background))";
const CLEANABLE_COLOR = "var(--context-segment-5)";

interface OverviewPart extends StorageCylinderSegment {
	readonly label: string;
	/** 指到时显示在总数下方的构成。 */
	readonly detail: string;
	readonly onSelect?: () => void;
}

/** 运行所需、可以清理各合成一段；你的内容按类别分段。 */
function toParts(shares: readonly StorageShareView[], scrollTo: (kind: "clean" | "largest") => void): OverviewPart[] {
	return shares.flatMap((share): OverviewPart[] => {
		if (share.kind === "yours") {
			return share.items.map((item) => ({
				id: item.id,
				label: item.label,
				bytes: item.bytes,
				color: CONTENT_COLORS[item.id] ?? REQUIRED_COLOR,
				detail: share.label,
				onSelect: item.onOpen ?? (() => scrollTo("largest")),
			}));
		}
		const cleanable = share.kind === "cleanable";
		return [
			{
				id: share.kind,
				label: share.label,
				bytes: share.bytes,
				color: cleanable ? CLEANABLE_COLOR : REQUIRED_COLOR,
				detail: share.items
					.filter((item) => item.bytes > 0)
					.sort((a, b) => b.bytes - a.bytes)
					.slice(0, 3)
					.map((item) => `${item.label} ${formatFileSize(item.bytes)}`)
					.join(" · "),
				...(cleanable ? { onSelect: () => scrollTo("clean") } : {}),
			},
		];
	});
}

export function StorageSettingsView(props: StorageSettingsViewProps): JSX.Element {
	const { labels, overview, cleanActions, largest, cleaning, scanning } = props;
	// 首次扫描前先按完整清单占位，有结果后只留真的有内容的条目。
	const visibleActions = overview ? cleanActions.filter((item) => item.bytes > 0 || item.blocked) : cleanActions;
	return (
		<div className="mx-auto w-full max-w-[680px] px-8 pt-2 pb-16">
			<h1 className="mb-1.5 text-[20px] font-bold text-foreground">{labels.title}</h1>
			<p className="text-[13px] text-muted-foreground">{labels.description}</p>

			{props.error && (
				<p role="alert" className="mt-4 text-[12px] text-destructive">
					{props.error}
				</p>
			)}

			<StorageOverview {...props} />

			<PlainSection section={props.cleanSection} title={labels.sections.clean}>
				<div className="-mx-3">
					{visibleActions.map((action) => (
						<CleanActionRow
							key={action.id}
							action={action}
							disabled={cleaning || action.bytes === 0}
							emptyLabel={overview ? labels.inUse : "—"}
							onToggle={(selected) => props.onToggleClean(action.id, selected)}
						/>
					))}
				</div>
				<CleanFooter
					labels={labels}
					totalBytes={overview?.totalBytes ?? 0}
					selectedBytes={cleanActions.reduce((sum, action) => sum + (action.selected ? action.bytes : 0), 0)}
					ready={overview !== null && !scanning}
					cleaning={cleaning}
					result={props.cleanResult}
					empty={visibleActions.length === 0}
					onClean={props.onClean}
				/>
			</PlainSection>

			<section className="mt-14 flex items-center gap-8">
				<div className="min-w-0 flex-1">
					<h2 className="text-[15px] font-semibold text-foreground">{labels.assistTitle}</h2>
					<p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">{labels.assistDescription}</p>
					{props.assistPotential && <p className="mt-1.5 text-[12px] text-primary">{props.assistPotential}</p>}
				</div>
				<Button variant="field" onClick={props.onAssist}>
					<span aria-hidden="true" className="icon-[solar--magic-stick-3-linear] h-3.5 w-3.5" />
					{labels.assistAction}
				</Button>
			</section>

			{largest.length > 0 && (
				<PlainSection
					section={props.largestSection}
					title={labels.sections.largest}
					description={labels.largestDescription}
				>
					<ul className="-mx-3">
						{largest.map((row) => (
							<OwnerRow key={row.id} row={row} labels={labels} />
						))}
					</ul>
				</PlainSection>
			)}
		</div>
	);
}

/** 不画框的分区：只靠标题与留白分层；保留设置搜索定位用的锚点。 */
function PlainSection({
	section,
	title,
	description,
	children,
}: {
	readonly section: SettingSectionMeta;
	readonly title: string;
	readonly description?: string;
	readonly children: ReactNode;
}): JSX.Element {
	return (
		<section
			className="mt-14"
			data-setting-section-id={section.id}
			data-setting-section-highlight-target={section.id}
		>
			<SettingHeading section={section} title={title} />
			{description && <p className="mt-1.5 text-[12px] text-muted-foreground">{description}</p>}
			<div className="mt-3">{children}</div>
		</section>
	);
}

function StorageOverview({
	labels,
	overview,
	overviewSection,
	cleanSection,
	largestSection,
	scanning,
	cleaning,
	onRescan,
}: StorageSettingsViewProps): JSX.Element {
	const [activeId, setActiveId] = useState<string | null>(null);
	const parts = toParts(overview?.shares ?? [], (kind) => {
		const id = kind === "clean" ? cleanSection.id : largestSection.id;
		document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
	});
	const active = parts.find((part) => part.id === activeId);
	const total = overview?.totalBytes ?? 0;
	const cleanableBytes = parts.find((part) => part.id === "cleanable")?.bytes ?? 0;
	const [amount, unit] = overview ? formatFileSize(active?.bytes ?? total).split(" ") : ["", ""];
	const hint = cleanableBytes > 0 ? labels.cleanableHint(formatFileSize(cleanableBytes)) : "";

	return (
		<section
			id={overviewSection.id}
			aria-label={labels.sections.overview}
			data-setting-section-id={overviewSection.id}
			data-setting-section-highlight-target={overviewSection.id}
			className="mt-10"
		>
			<div className="flex items-start justify-between gap-4">
				{/* 指到某一类时，这里直接读出它的大小与构成，不用浮层；三行高度固定，不会跳动。 */}
				<div className="min-w-0">
					<div className="text-[12px] text-muted-foreground">{active?.label ?? labels.total}</div>
					<div className="mt-2 -ml-0.5 flex items-baseline gap-1.5">
						{overview ? (
							<span className="text-[40px] leading-none font-semibold tracking-tight text-foreground">{amount}</span>
						) : (
							<span className="ml-0.5 text-[20px] leading-10 text-muted-foreground">
								{scanning ? labels.scanning : "—"}
							</span>
						)}
						<span className="text-[15px] text-muted-foreground">{unit}</span>
						{active && total > 0 && (
							<span className="ml-1.5 text-[13px] text-muted-foreground">{formatPercent(active.bytes / total)}</span>
						)}
					</div>
					<div className="mt-2.5 h-4 truncate text-[12px] text-muted-foreground">{active ? active.detail : hint}</div>
				</div>
				<Button
					variant="ghost"
					size="icon-sm"
					className="-mr-1.5"
					title={scanning ? labels.scanning : labels.rescan}
					aria-label={scanning ? labels.scanning : labels.rescan}
					disabled={scanning || cleaning}
					onClick={onRescan}
				>
					<span
						aria-hidden="true"
						className={cn("icon-[solar--refresh-linear] h-4 w-4", scanning && "animate-spin")}
					/>
				</Button>
			</div>

			<div className="mt-6">
				<StorageCylinder
					segments={parts}
					capacityBytes={overview?.capacityBytes ?? 0}
					activeId={activeId}
					onActiveChange={setActiveId}
				/>
			</div>

			<ul className="mt-5 -ml-2 flex min-h-12 flex-wrap justify-between gap-y-2">
				{parts
					.filter((part) => part.bytes > 0)
					.map((part) => (
						<li key={part.id}>
							<Button
								variant="ghost"
								className={cn(
									"h-auto flex-col items-start gap-0.5 px-2 py-1 font-normal",
									activeId === part.id && "bg-accent/50",
								)}
								onMouseEnter={() => setActiveId(part.id)}
								onMouseLeave={() => setActiveId(null)}
								onFocus={() => setActiveId(part.id)}
								onBlur={() => setActiveId(null)}
								onClick={part.onSelect}
							>
								<span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
									<span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: part.color }} />
									{part.label}
								</span>
								<span className="pl-3.5 text-[13px] font-medium text-foreground tabular-nums">
									{formatFileSize(part.bytes)}
								</span>
							</Button>
						</li>
					))}
			</ul>
		</section>
	);
}

function CleanActionRow({
	action,
	disabled,
	emptyLabel,
	onToggle,
}: {
	readonly action: StorageCleanActionView;
	readonly disabled: boolean;
	readonly emptyLabel: string;
	readonly onToggle: (selected: boolean) => void;
}): JSX.Element {
	const available = action.bytes > 0;
	const checked = action.selected && available;
	return (
		<label
			className={cn(
				"flex items-center gap-3.5 rounded-lg px-3 py-3 transition-colors duration-200 has-focus-visible:bg-accent/40",
				disabled ? "cursor-default" : "cursor-pointer hover:bg-accent/40",
			)}
		>
			<input
				type="checkbox"
				className="sr-only"
				aria-label={action.title}
				checked={checked}
				disabled={disabled}
				onChange={(event) => onToggle(event.target.checked)}
			/>
			<span
				aria-hidden="true"
				className={cn(
					"flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full transition-colors duration-200",
					checked ? "bg-primary text-primary-foreground" : "bg-muted-foreground/20 text-transparent",
					!available && "opacity-40",
				)}
			>
				<span className="icon-[mdi--check] h-3 w-3" />
			</span>
			<span className="min-w-0 flex-1">
				<span className="block text-[13px] font-medium text-foreground">{action.title}</span>
				<span className="mt-1 block text-[12px] text-muted-foreground">{action.description}</span>
			</span>
			<span
				className={cn(
					"shrink-0 text-[13px] tabular-nums",
					checked ? "font-medium text-foreground" : "text-muted-foreground",
				)}
			>
				{available ? formatFileSize(action.bytes) : emptyLabel}
			</span>
		</label>
	);
}

function CleanFooter({
	labels,
	totalBytes,
	selectedBytes,
	ready,
	cleaning,
	result,
	empty,
	onClean,
}: {
	readonly labels: StorageSettingsViewLabels;
	readonly totalBytes: number;
	readonly selectedBytes: number;
	readonly ready: boolean;
	readonly cleaning: boolean;
	readonly result: string | null;
	readonly empty: boolean;
	readonly onClean: () => void;
}): JSX.Element {
	let status: ReactNode = empty ? labels.nothingToClean : labels.selectHint;
	if (selectedBytes > 0) status = labels.afterClean(formatFileSize(totalBytes - selectedBytes));
	if (result) {
		status = (
			<span className="flex items-center gap-1.5 text-foreground">
				<span aria-hidden="true" className="icon-[solar--check-circle-linear] h-4 w-4 shrink-0 text-emerald-400" />
				{result}
			</span>
		);
	}
	return (
		<div className={cn("flex items-center justify-between gap-4", !empty && "mt-4 pl-8")}>
			<div role="status" className="min-w-0 text-[12px] text-muted-foreground tabular-nums">
				{status}
			</div>
			{!empty && (
				<Button variant="primary" disabled={!ready || cleaning || selectedBytes === 0} onClick={onClean}>
					{cleaning ? labels.cleaning : selectedBytes > 0 ? labels.clean(formatFileSize(selectedBytes)) : labels.cleanEmpty}
				</Button>
			)}
		</div>
	);
}

function OwnerRow({
	row,
	labels,
}: {
	readonly row: StorageOwnerRowView;
	readonly labels: StorageSettingsViewLabels;
}): JSX.Element {
	return (
		<li className="group relative flex items-center gap-3.5 rounded-lg px-3 py-2.5 transition-colors duration-200 hover:bg-accent/40">
			<span
				aria-hidden="true"
				className={cn(
					"h-[18px] w-[18px] shrink-0 text-muted-foreground",
					row.kind === "conversations" ? "icon-[solar--chat-round-line-linear]" : "icon-[solar--folder-linear]",
				)}
			/>
			<div className="min-w-0 flex-1">
				{/* 整行都能点：按钮的热区铺满整行，右侧操作浮在它上面。 */}
				<Button
					variant="link"
					className="h-auto max-w-full justify-start p-0 text-[13px] text-foreground after:absolute after:inset-0 hover:no-underline active:not-aria-[haspopup]:translate-y-0"
					aria-label={`${row.onOpen ? labels.open : labels.reveal} ${row.title}`}
					onClick={row.onOpen ?? row.onReveal}
				>
					<span className="truncate" title={row.title}>
						{row.title}
					</span>
				</Button>
				<div className="mt-0.5 truncate text-[12px] text-muted-foreground">{row.meta}</div>
			</div>
			<div className="relative flex shrink-0 items-center opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100">
				{row.onOpen && (
					<RowAction
						icon="icon-[solar--folder-open-linear]"
						label={labels.reveal}
						title={row.title}
						onClick={row.onReveal}
					/>
				)}
				{row.onDelete && (
					<RowAction
						icon="icon-[solar--trash-bin-trash-linear]"
						label={labels.delete}
						title={row.title}
						onClick={row.onDelete}
					/>
				)}
			</div>
			<span className="w-16 shrink-0 text-right text-[13px] font-medium text-foreground tabular-nums">
				{formatFileSize(row.bytes)}
			</span>
		</li>
	);
}

function RowAction({
	icon,
	label,
	title,
	onClick,
}: {
	readonly icon: string;
	readonly label: string;
	readonly title: string;
	readonly onClick: () => void;
}): JSX.Element {
	return (
		<Button variant="ghost" size="icon-sm" title={label} aria-label={`${label} ${title}`} onClick={onClick}>
			<span aria-hidden="true" className={cn(icon, "h-4 w-4")} />
		</Button>
	);
}

function formatPercent(ratio: number): string {
	return ratio < 0.01 ? "<1%" : `${Math.round(ratio * 100)}%`;
}
