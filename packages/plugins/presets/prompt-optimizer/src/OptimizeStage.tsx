import { useTranslation } from "@vetta-org/plugin-sdk";
import { ScrollFade, StageChoiceCard, StageDialogContent } from "@vetta-org/theme-ui/plugin-ui";
import { Button, Dialog, DialogDescription, DialogTitle } from "@vetta-org/ui";
import type { JSX, ReactNode } from "react";
import {
	type Candidate,
	type FlowState,
	cancelOptimize,
	confirmCandidate,
	confirmPreset,
	openSettings,
	selectCandidate,
	selectPreset,
	useFlowState,
} from "./flow";

const PLUGIN_ROOT = "prompt-optimizer";

type StagedState = Exclude<FlowState, { phase: "idle" }>;

/**
 * 舞台浮层渲染在 body 下，插件样式要靠这一层根节点才生效。
 * 插件 CSS 编译成 `@scope`，类名只匹配根节点里面的元素、匹配不到根节点自己，所以这里不收 className，
 * 布局写在里面一层。
 */
function PluginRoot({ children }: { readonly children: ReactNode }): JSX.Element {
	return <div data-vetta-plugin-root={PLUGIN_ROOT}>{children}</div>;
}

/** 卡片依次浮起（po-rise），每张晚一点点。 */
function riseDelay(index: number): { animationDelay: string } {
	return { animationDelay: `${index * 40}ms` };
}

/** 与宿主选项目、选智能体同款的单列列表：上下边缘随滚动渐隐，四周留出选中描边的余量。 */
function ChoiceList({
	width,
	label,
	children,
}: {
	readonly width: string;
	readonly label: string;
	readonly children: ReactNode;
}): JSX.Element {
	return (
		<PluginRoot>
			<div className={`flex max-h-[calc(100vh-112px)] flex-col ${width}`}>
				<ScrollFade edges="both" fadeSize={32} className="min-h-0 flex-1 overflow-y-auto p-1.5">
					<div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
						{children}
					</div>
				</ScrollFade>
			</div>
		</PluginRoot>
	);
}

function PresetList({ state }: { readonly state: Extract<StagedState, { phase: "choosing" }> }): JSX.Element {
	const { t } = useTranslation();
	return (
		<ChoiceList width="w-[min(380px,calc(100vw-64px))]" label={t("stage.chooseTitle")}>
			{state.presets.map((preset, index) => (
				<StageChoiceCard
					key={preset.id}
					role="radio"
					selected={preset.id === state.selected}
					onClick={() => selectPreset(preset.id)}
					// 双击直接确定：挑中了不必再去点右边的按钮。
					onDoubleClick={() => {
						selectPreset(preset.id);
						confirmPreset();
					}}
					style={riseDelay(index)}
					className="po-rise flex w-full items-center gap-3 px-3 py-2.5"
				>
					<span
						className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-background text-muted-foreground"
						aria-hidden
					>
						<span className="icon-[solar--magic-wand-2-linear] h-5 w-5" />
					</span>
					<span className="flex min-w-0 flex-1 flex-col gap-0.5">
						<span className="truncate text-[13px] font-medium text-foreground">{preset.name}</span>
						<span className="line-clamp-2 text-[12px] leading-relaxed text-muted-foreground/80">
							{preset.instruction}
						</span>
					</span>
				</StageChoiceCard>
			))}
		</ChoiceList>
	);
}

function CandidateBody({ candidate }: { readonly candidate: Candidate }): JSX.Element {
	const { t } = useTranslation();
	if (candidate.status === "failed") {
		return <span className="text-[13px] text-muted-foreground">{t("stage.candidateFailed")}</span>;
	}
	if (candidate.text === "") {
		return (
			<span className="flex w-full flex-col gap-2 py-1" aria-label={t("stage.generating")}>
				<span className="po-shimmer h-2.5 w-11/12 rounded-full" />
				<span className="po-shimmer h-2.5 w-3/4 rounded-full" />
			</span>
		);
	}
	return (
		<span className="w-full whitespace-pre-wrap break-words text-[13px] leading-relaxed text-foreground">
			{candidate.text}
			{candidate.status === "streaming" ? <span className="po-caret" aria-hidden /> : null}
		</span>
	);
}

function CandidateList({ state }: { readonly state: Extract<StagedState, { phase: "results" }> }): JSX.Element {
	const { t } = useTranslation();
	return (
		<ChoiceList width="w-[min(560px,calc(100vw-64px))]" label={t("stage.pickTitle")}>
			{state.candidates.map((candidate, index) => (
				<StageChoiceCard
					// biome-ignore lint/suspicious/noArrayIndexKey: 候选按生成顺序固定，没有别的身份。
					key={index}
					role="radio"
					selected={state.selected === index}
					disabled={candidate.status !== "done"}
					onClick={() => selectCandidate(index)}
					onDoubleClick={() => {
						selectCandidate(index);
						confirmCandidate();
					}}
					style={riseDelay(index)}
					className={`po-rise flex w-full flex-col items-start gap-1.5 px-4 py-3 ${
						candidate.status === "failed" ? "opacity-60" : ""
					}`}
				>
					<span className="flex items-center gap-1.5 text-[12px] text-muted-foreground/70">
						{t("stage.candidateLabel", { index: index + 1 })}
						{candidate.status === "streaming" ? (
							<span className="icon-[solar--refresh-linear] h-3 w-3 animate-spin" aria-hidden />
						) : null}
					</span>
					<CandidateBody candidate={candidate} />
				</StageChoiceCard>
			))}
		</ChoiceList>
	);
}

/** 右侧说明列，排法与宿主选项目的舞台一致：标题、说明、原文，底下两颗整宽按钮。 */
function Caption({ state }: { readonly state: StagedState }): JSX.Element {
	const { t } = useTranslation();
	const choosing = state.phase === "choosing";
	const generating = state.phase === "results" && state.candidates.some((candidate) => candidate.status === "streaming");
	const canConfirm = choosing || (state.phase === "results" && state.selected !== null);
	return (
		<PluginRoot>
			<div className="flex flex-col">
				<DialogTitle className="text-[20px] font-semibold text-foreground">
					{choosing ? t("stage.chooseTitle") : t("stage.pickTitle")}
				</DialogTitle>
				<DialogDescription className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
					{choosing ? t("stage.chooseHint") : generating ? t("stage.generating") : t("stage.pickHint")}
				</DialogDescription>
				<p className="mt-6 text-[12px] text-muted-foreground/70">{t("stage.original")}</p>
				<p className="mt-1.5 line-clamp-6 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-foreground/80">
					{state.draft}
				</p>
				<Button variant="primary" className="mt-7 w-full" disabled={!canConfirm} onClick={choosing ? confirmPreset : confirmCandidate}>
					{choosing ? t("stage.optimize") : t("stage.use")}
				</Button>
				<Button variant="field" className="mt-2 w-full" onClick={cancelOptimize}>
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
					toolbar={[
						{ key: "settings", icon: "icon-[solar--settings-linear]", label: t("stage.settings"), onClick: openSettings },
					]}
					// 焦点留在舞台上，不落到第一张卡：免得一打开就像选中了什么。
					onOpenAutoFocus={(event) => event.preventDefault()}
					artwork={staged.phase === "choosing" ? <PresetList state={staged} /> : <CandidateList state={staged} />}
				>
					<Caption state={staged} />
				</StageDialogContent>
			) : null}
		</Dialog>
	);
}
