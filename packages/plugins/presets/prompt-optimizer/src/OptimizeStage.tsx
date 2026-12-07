import { useTranslation } from "@vetta-org/plugin-sdk";
import { StageDialogContent } from "@vetta-org/theme-ui/plugin-ui";
import { Button, Dialog, DialogDescription, DialogTitle } from "@vetta-org/ui";
import type { JSX, ReactNode } from "react";
import {
	type Candidate,
	type FlowState,
	cancelOptimize,
	confirmCandidate,
	confirmPreset,
	selectCandidate,
	selectPreset,
	useFlowState,
} from "./flow";

const PLUGIN_ROOT = "prompt-optimizer";

/** 舞台浮层渲染在 body 下，插件样式要靠这一层根节点才生效。 */
function PluginRoot({ children, className }: { readonly children: ReactNode; readonly className?: string }): JSX.Element {
	return (
		<div data-vetta-plugin-root={PLUGIN_ROOT} className={className}>
			{children}
		</div>
	);
}

/** 可选中的一张卡：方向或候选。用 radio 语义，方向键之外点一下即选。 */
function ChoiceCard({
	selected,
	disabled,
	index,
	onSelect,
	onConfirm,
	children,
}: {
	readonly selected: boolean;
	readonly disabled?: boolean;
	readonly index: number;
	readonly onSelect: () => void;
	readonly onConfirm: () => void;
	readonly children: ReactNode;
}): JSX.Element {
	return (
		<button
			type="button"
			role="radio"
			aria-checked={selected}
			disabled={disabled}
			onClick={onSelect}
			// 双击直接确定：挑中了不必再去点右边的按钮。
			onDoubleClick={onConfirm}
			style={{ animationDelay: `${index * 40}ms` }}
			className={`po-rise flex min-h-0 flex-col items-start gap-1.5 rounded-2xl px-4 py-3.5 text-left outline-none transition-[background-color,box-shadow,transform] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default ${
				selected
					? "bg-primary/10 shadow-[inset_0_0_0_1.5px_var(--primary)]"
					: "bg-card shadow-sm hover:-translate-y-px hover:shadow-md"
			}`}
		>
			{children}
		</button>
	);
}

function CandidateBody({ candidate }: { readonly candidate: Candidate }): JSX.Element {
	const { t } = useTranslation();
	if (candidate.status === "failed") {
		return <span className="text-[12px] text-muted-foreground">{t("stage.candidateFailed")}</span>;
	}
	if (candidate.text === "") {
		return (
			<span className="flex w-full flex-col gap-2 py-1" aria-label={t("stage.generating")}>
				<span className="po-shimmer h-2.5 w-11/12 rounded-full" />
				<span className="po-shimmer h-2.5 w-4/5 rounded-full" />
				<span className="po-shimmer h-2.5 w-2/3 rounded-full" />
			</span>
		);
	}
	return (
		<span className="max-h-[52vh] w-full overflow-y-auto whitespace-pre-wrap break-words text-[13px] leading-relaxed text-foreground">
			{candidate.text}
			{candidate.status === "streaming" ? <span className="po-caret" aria-hidden /> : null}
		</span>
	);
}

function Artwork({ state }: { readonly state: Exclude<FlowState, { phase: "idle" }> }): JSX.Element {
	const { t } = useTranslation();
	if (state.phase === "choosing") {
		return (
			<PluginRoot key="choosing" className="w-[min(640px,calc(100vw-360px))] min-w-[280px]">
				<div role="radiogroup" aria-label={t("stage.chooseTitle")} className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
					{state.presets.map((preset, index) => (
						<ChoiceCard
							key={preset.id}
							index={index}
							selected={preset.id === state.selected}
							onSelect={() => selectPreset(preset.id)}
							onConfirm={() => {
								selectPreset(preset.id);
								confirmPreset();
							}}
						>
							<span className="text-[14px] font-semibold text-foreground">{preset.name}</span>
							<span className="line-clamp-3 text-[12px] leading-relaxed text-muted-foreground">{preset.instruction}</span>
						</ChoiceCard>
					))}
				</div>
			</PluginRoot>
		);
	}
	return (
		<PluginRoot key="results" className="w-[min(920px,calc(100vw-360px))] min-w-[280px]">
			<div
				role="radiogroup"
				aria-label={t("stage.pickTitle")}
				className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] items-start gap-3"
			>
				{state.candidates.map((candidate, index) => (
					<ChoiceCard
						// biome-ignore lint/suspicious/noArrayIndexKey: 候选按生成顺序固定，没有别的身份。
						key={index}
						index={index}
						selected={state.selected === index}
						disabled={candidate.status !== "done"}
						onSelect={() => selectCandidate(index)}
						onConfirm={() => {
							selectCandidate(index);
							confirmCandidate();
						}}
					>
						<span className="text-[11px] font-medium tracking-wide text-muted-foreground">
							{t("stage.candidateLabel", { index: index + 1 })}
						</span>
						<CandidateBody candidate={candidate} />
					</ChoiceCard>
				))}
			</div>
		</PluginRoot>
	);
}

function Caption({ state }: { readonly state: Exclude<FlowState, { phase: "idle" }> }): JSX.Element {
	const { t } = useTranslation();
	const choosing = state.phase === "choosing";
	const generating = state.phase === "results" && state.candidates.some((candidate) => candidate.status === "streaming");
	const canConfirm = choosing || (state.phase === "results" && state.selected !== null);
	return (
		<PluginRoot className="flex flex-col gap-4">
			<div className="flex flex-col gap-1.5">
				<DialogTitle className="text-[17px] font-semibold text-foreground">
					{choosing ? t("stage.chooseTitle") : t("stage.pickTitle")}
				</DialogTitle>
				<DialogDescription className="text-[12px] leading-relaxed text-muted-foreground">
					{choosing ? t("stage.chooseHint") : generating ? t("stage.generating") : t("stage.pickHint")}
				</DialogDescription>
			</div>
			<div className="flex flex-col gap-1">
				<span className="text-[11px] font-medium tracking-wide text-muted-foreground">{t("stage.original")}</span>
				<p className="line-clamp-6 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-foreground/80">
					{state.draft}
				</p>
			</div>
			<div className="flex gap-2">
				<Button size="sm" disabled={!canConfirm} onClick={choosing ? confirmPreset : confirmCandidate}>
					{choosing ? t("stage.optimize") : t("stage.use")}
				</Button>
				<Button size="sm" variant="ghost" onClick={cancelOptimize}>
					{t("stage.cancel")}
				</Button>
			</div>
		</PluginRoot>
	);
}

/**
 * 全局浮层：选项优化时挑方向、多个结果时挑候选，都在同一个舞台上完成。
 * 从挑方向到出结果不关舞台，只换内容，免得一闪一闪。
 */
export function OptimizeStage(): JSX.Element {
	const { t } = useTranslation();
	const state = useFlowState();
	const staged = state.phase === "choosing" || (state.phase === "results" && state.staged) ? state : null;
	return (
		<Dialog
			open={staged !== null}
			onOpenChange={(next) => {
				if (!next) cancelOptimize();
			}}
		>
			{staged ? (
				<StageDialogContent
					closeLabel={t("stage.close")}
					// 焦点留在舞台上，不落到第一张卡：免得一打开就像选中了什么。
					onOpenAutoFocus={(event) => event.preventDefault()}
					artwork={<Artwork state={staged} />}
				>
					<Caption state={staged} />
				</StageDialogContent>
			) : null}
		</Dialog>
	);
}
