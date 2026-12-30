import { Button } from "@vetta-org/ui/button";
import { cn } from "@vetta-org/ui/utils";
import { type JSX, useState } from "react";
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
	type PortsTabPanelViewProps,
	SectionLabel,
	SkeletonRows,
	usePortRowRenderer,
} from "./PortsTabPanelParts";

export type {
	PortForwardViewItem,
	PortForwardViewStatus,
	PortRowViewItem,
	PortScanState,
	PortsTabPanelViewLabels,
	PortsTabPanelViewProps,
} from "./PortsTabPanelParts";

/**
 * 活动面板「端口映射」页：远程项目里，远端有哪些服务在跑、哪些已经映射到本机。
 *
 * 一行一个服务，按启动时间从新到旧：刚起的那个 dev server 总在最上面。系统端口（22 这类）
 * 与内核派出的临时端口各自折叠在列表末尾——它们总在，但几乎从来不是用户要找的东西。
 * 去掉分隔线和卡片边框，只靠留白与悬停底色分组：这一页要扫的是端口号和名字，线条只会抢眼。
 */
export function PortsTabPanelView(props: PortsTabPanelViewProps): JSX.Element {
	const { rows, scanState, labels, errorMessage, onRefresh } = props;
	const [manualOpen, setManualOpen] = useState(false);
	const renderRow = usePortRowRenderer(props, true);

	const groups = groupRows(rows);
	// 已映射的单独成段放在最上面：那是用户正在用的，其余是「还可以接过来的」。
	const mapped = groups.main.filter((row) => row.forward);
	const unmapped = groups.main.filter((row) => !row.forward);
	const nothingToShow = rows.length === 0 && scanState !== "loading";
	// 没有任何东西可点时手动那行自己展开：此时它是唯一的入口，藏在「+」后面等于没有入口。
	// 远端没有扫描工具（scanUnsupported）走的正是这条路。
	const showManual = manualOpen || nothingToShow;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="flex shrink-0 items-start gap-3 px-5 pt-4 pb-3">
				<PortsHeading rows={rows} labels={labels} />
				<div className="flex shrink-0 items-center gap-1 pt-0.5">
					<IconButton
						icon={cn("icon-[solar--refresh-linear]", scanState === "loading" && "animate-spin")}
						title={labels.refresh}
						onClick={onRefresh}
					/>
					<Button
						variant="ghost"
						size="xs"
						title={labels.addManual}
						aria-label={labels.addManual}
						aria-pressed={showManual}
						onClick={() => setManualOpen((open) => !open)}
						className={cn(
							"h-7 gap-1 rounded-lg px-2.5 text-[12px] text-muted-foreground hover:text-foreground",
							showManual && "bg-accent text-foreground",
						)}
					>
						<span aria-hidden className="icon-[solar--add-circle-linear] h-3.5 w-3.5" />
						{labels.manualTitle}
					</Button>
				</div>
			</header>

			<div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2.5 pb-6">
				{showManual ? <ManualForwardForm {...props} /> : null}
				{errorMessage ? <PortsErrorMessage message={errorMessage} /> : null}
				{rows.length === 0 && scanState === "loading" ? <SkeletonRows /> : null}
				{nothingToShow ? <PortsEmpty labels={labels} /> : null}

				{mapped.length > 0 ? (
					<section>
						<SectionLabel label={labels.sectionForwarded} count={mapped.length} />
						<ul className="space-y-1.5">{mapped.map(renderRow)}</ul>
					</section>
				) : null}

				{unmapped.length > 0 ? (
					<section>
						<SectionLabel label={labels.sectionRunning} count={unmapped.length} />
						<ul className="space-y-1">{unmapped.map(renderRow)}</ul>
					</section>
				) : null}

				<ForwardFailures rows={rows} />
				<FoldedPorts groups={groups} labels={labels} renderRow={renderRow} />
				<PortsScanNote {...props} />
			</div>
		</div>
	);
}
