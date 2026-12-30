import { cn } from "@vetta-org/ui/utils";
import type { JSX } from "react";
import {
	FoldedPorts,
	ForwardFailures,
	groupRows,
	IconButton,
	ManualForwardForm,
	PortsEmpty,
	PortsErrorMessage,
	PortsHeading,
	PortsScanNote,
	type PortsTabPanelViewLabels,
	type PortsTabPanelViewProps,
	SectionLabel,
	SkeletonRows,
	usePortRowRenderer,
} from "./PortsTabPanelParts";
import { SPLIT_CARD_CLASS } from "./split-surface";

export interface PortsSplitViewLabels extends PortsTabPanelViewLabels {
	/** 右侧还没有任何映射时的提示。 */
	readonly forwardedEmpty: string;
	/** 左侧没有剩余服务（都已映射）时的提示。 */
	readonly noOtherServices: string;
}

export interface PortsSplitViewProps extends PortsTabPanelViewProps {
	readonly labels: PortsSplitViewLabels;
}

/**
 * 「端口映射」的宽屏布局：左边是远端在跑的服务，右边是已经接到本机的。
 *
 * 点「映射」服务就从左边移到右边，同一个端口不会在两边各出现一次。右边总有手动填端口的
 * 入口，不必像窄栏那样收在按钮后面。
 */
export function PortsSplitView(props: PortsSplitViewProps): JSX.Element {
	const { rows, scanState, labels, errorMessage, onRefresh } = props;
	const renderRow = usePortRowRenderer(props, false);
	const groups = groupRows(rows);
	const mapped = groups.main.filter((row) => row.forward);
	const unmapped = groups.main.filter((row) => !row.forward);
	const loading = scanState === "loading";
	const onlyMapped = rows.length > 0 && mapped.length === rows.length;

	return (
		<div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
			<section aria-label={labels.heading} className="flex min-w-0 flex-1 flex-col">
				<header className="flex shrink-0 items-start gap-3 px-5 pt-3 pb-3">
					<PortsHeading rows={rows} labels={labels} />
					<IconButton
						icon={cn("icon-[solar--refresh-linear]", loading && "animate-spin")}
						title={labels.refresh}
						onClick={onRefresh}
					/>
				</header>
				<div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2.5 pb-6">
					{rows.length === 0 ? loading ? <SkeletonRows /> : <PortsEmpty labels={labels} /> : null}
					{unmapped.length > 0 ? <ul className="space-y-1">{unmapped.map(renderRow)}</ul> : null}
					{onlyMapped && scanState === "ready" ? (
						<p className="px-3 text-[12px] text-muted-foreground/60">{labels.noOtherServices}</p>
					) : null}
					<FoldedPorts groups={groups} labels={labels} renderRow={renderRow} />
					<PortsScanNote {...props} />
				</div>
			</section>

			<section
				aria-label={labels.sectionForwarded}
				className={cn("flex w-[clamp(320px,42%,520px)] shrink-0 flex-col", SPLIT_CARD_CLASS)}
			>
				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2.5 pt-3 pb-4">
					<ManualForwardForm {...props} />
					{errorMessage ? <PortsErrorMessage message={errorMessage} /> : null}
					{mapped.length > 0 ? (
						<div>
							<SectionLabel label={labels.sectionForwarded} count={mapped.length} />
							<ul className="space-y-1">{mapped.map(renderRow)}</ul>
						</div>
					) : (
						<p className="px-3 text-[12px] text-muted-foreground/60 leading-relaxed">{labels.forwardedEmpty}</p>
					)}
					<ForwardFailures rows={rows} />
				</div>
			</section>
		</div>
	);
}
