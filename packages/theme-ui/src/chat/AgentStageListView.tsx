import { cn } from "@vetta-org/ui/utils";
import type { JSX, ReactNode } from "react";
import { ScrollFade } from "../shared/ScrollFade";

export interface AgentStageOptionView {
	readonly key: string;
	readonly title: string;
	readonly subtitle?: string;
	readonly avatarUrls?: readonly string[];
	readonly selected: boolean;
}

export interface AgentStageSectionView {
	readonly label: string;
	readonly options: readonly AgentStageOptionView[];
}

export interface AgentStageListViewLabels {
	readonly searchPlaceholder: string;
	readonly clear: string;
	readonly empty: string;
	readonly loading: string;
	readonly error: string;
	readonly retry: string;
}

export type AgentStageListStatus = "loading" | "error" | "ready";

export interface AgentStageListViewProps {
	readonly status: AgentStageListStatus;
	readonly sections: readonly AgentStageSectionView[];
	readonly labels: AgentStageListViewLabels;
	readonly searchVisible: boolean;
	readonly query: string;
	/** 已经选了某一项时才出现「不指定」：没选时它和关掉浮层是一回事。 */
	readonly clearVisible: boolean;
	readonly onQueryChange: (query: string) => void;
	readonly onSelect: (key: string | null) => void;
	readonly onRetry: () => void;
}

/** 头像格子的边长；团队拼贴与单个智能体头像共用，标题因此在同一条竖线上对齐。 */
const AVATAR_BOX = "h-10 w-10";
const MOSAIC_CELLS = 4;

/**
 * 舞台浮层里的团队 / 智能体列表：单列竖排，滚动时上下边缘渐隐，选中项用与图标选择同款的蓝色描边。
 * 只管展示；放进 `StageDialogContent` 的 artwork 里用。
 */
export function AgentStageListView({
	status,
	sections,
	labels,
	searchVisible,
	query,
	clearVisible,
	onQueryChange,
	onSelect,
	onRetry,
}: AgentStageListViewProps): JSX.Element {
	const nothingVisible = sections.every((section) => section.options.length === 0);
	return (
		<div className="flex max-h-[calc(100vh-112px)] w-[min(380px,calc(100vw-64px))] flex-col">
			{searchVisible && (
				<label className="mx-1.5 mb-4 flex h-10 shrink-0 items-center gap-2.5 rounded-xl bg-card px-3.5 text-muted-foreground">
					<span className="icon-[solar--magnifer-linear] h-4 w-4 shrink-0" aria-hidden />
					<input
						type="search"
						value={query}
						onChange={(event) => onQueryChange(event.target.value)}
						placeholder={labels.searchPlaceholder}
						aria-label={labels.searchPlaceholder}
						className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground/60"
					/>
				</label>
			)}
			{/* 选中项的蓝色描边画在卡片外侧，四周留出余量，免得被滚动容器裁掉。 */}
			<ScrollFade edges="both" fadeSize={32} className="min-h-0 flex-1 overflow-y-auto p-1.5">
				{clearVisible && (
					<button
						type="button"
						onClick={() => onSelect(null)}
						className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
					>
						<span className="icon-[solar--close-circle-linear] h-3.5 w-3.5 shrink-0" aria-hidden />
						{labels.clear}
					</button>
				)}
				{status === "loading" ? (
					<StageNote>{labels.loading}</StageNote>
				) : status === "error" ? (
					<div className="flex items-center justify-between gap-3 px-1 py-3">
						<p role="alert" className="text-[13px] text-destructive">
							{labels.error}
						</p>
						<button
							type="button"
							onClick={onRetry}
							className="rounded-lg bg-card px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:bg-accent"
						>
							{labels.retry}
						</button>
					</div>
				) : nothingVisible ? (
					<div role="listbox">
						<StageNote>{labels.empty}</StageNote>
					</div>
				) : (
					sections.map((section) =>
						section.options.length === 0 ? null : (
							<section key={section.label} className="mb-5 last:mb-0">
								<p className="px-1 pb-2 text-[12px] text-muted-foreground/70">{section.label}</p>
								<div role="listbox" aria-label={section.label} className="flex flex-col gap-1.5">
									{section.options.map((option) => (
										<StageOption key={option.key} option={option} onSelect={onSelect} />
									))}
								</div>
							</section>
						),
					)
				)}
			</ScrollFade>
		</div>
	);
}

function StageOption({
	option,
	onSelect,
}: {
	readonly option: AgentStageOptionView;
	readonly onSelect: (key: string) => void;
}): JSX.Element {
	const avatars = option.avatarUrls ?? [];
	return (
		<button
			type="button"
			role="option"
			aria-selected={option.selected}
			onClick={() => onSelect(option.key)}
			className={cn(
				"flex w-full items-center gap-3 rounded-xl bg-card px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent",
				// 与图标选择的选中描边同色同粗细，隔一圈底色浮在卡片外。
				option.selected && "ring-2 ring-blue-500 ring-offset-2 ring-offset-background",
			)}
		>
			{avatars.length > 1 ? (
				<AvatarMosaic avatarUrls={avatars} />
			) : avatars[0] ? (
				<img src={avatars[0]} alt="" className={cn(AVATAR_BOX, "shrink-0 rounded-full object-cover")} />
			) : (
				<span
					className={cn(AVATAR_BOX, "flex shrink-0 items-center justify-center rounded-full bg-accent text-muted-foreground")}
					aria-hidden
				>
					<span className="icon-[solar--users-group-rounded-linear] h-5 w-5" />
				</span>
			)}
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="truncate text-[13px] font-medium text-foreground">{option.title}</span>
				{option.subtitle && (
					<span className="truncate text-[12px] text-muted-foreground/80" title={option.subtitle}>
						{option.subtitle}
					</span>
				)}
			</span>
		</button>
	);
}

/** 团队成员的 2×2 头像拼贴，与单个头像占同样大小；超过四人时最后一格显示 +n。 */
function AvatarMosaic({ avatarUrls }: { readonly avatarUrls: readonly string[] }): JSX.Element {
	const overflow = avatarUrls.length > MOSAIC_CELLS ? avatarUrls.length - (MOSAIC_CELLS - 1) : 0;
	const shown = avatarUrls.slice(0, overflow ? MOSAIC_CELLS - 1 : MOSAIC_CELLS);
	return (
		<span className={cn(AVATAR_BOX, "grid shrink-0 grid-cols-2 gap-0.5")} aria-hidden data-avatar-mosaic="true">
			{shown.map((url, index) => (
				<img key={`${url}:${index}`} src={url} alt="" className="h-full w-full rounded-full object-cover" />
			))}
			{overflow > 0 && (
				<span
					className="flex h-full w-full items-center justify-center rounded-full bg-accent text-[9px] tabular-nums text-muted-foreground"
					data-avatar-overflow={overflow}
				>
					+{overflow}
				</span>
			)}
		</span>
	);
}

function StageNote({ children }: { readonly children: ReactNode }): JSX.Element {
	return <p className="px-1 py-3 text-[13px] text-muted-foreground/70">{children}</p>;
}
