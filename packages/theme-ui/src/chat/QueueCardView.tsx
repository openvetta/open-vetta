import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { Reorder, useDragControls } from "motion/react";
import type { JSX } from "react";

export interface QueueCardItem {
	id: string;
	displayText: string;
	kind?: "message" | "context_compaction";
	/** 压缩屏障之前的普通消息才允许跳过等待立即发送。 */
	canSendNow?: boolean;
}

export interface QueueCardViewLabels {
	empty: string;
	sendNow: string;
	edit?: string;
	delete: string;
}

/** abort/error 后队列暂停时的提示条：说明原因并提供「继续发送」入口。 */
export interface QueueCardPausedBanner {
	label: string;
	resumeLabel: string;
	onResume: () => void;
}

export interface QueueCardViewProps {
	items: readonly QueueCardItem[];
	labels: QueueCardViewLabels;
	onReorder: (orderedIds: readonly string[]) => void;
	onSendNow: (id: string) => void;
	onEdit?: (id: string) => void;
	onRemove: (id: string) => void;
	paused?: QueueCardPausedBanner;
}

export function QueueCardView({
	items,
	labels,
	onReorder,
	onSendNow,
	onEdit,
	onRemove,
	paused,
}: QueueCardViewProps): JSX.Element {
	// Reorder.Group needs a mutable array of the same value identities.
	const reorderValues = items as QueueCardItem[];

	if (items.length === 0) {
		return (
			<div className="flex flex-1 items-center justify-center px-4 py-6 text-xs text-muted-foreground">
				{labels.empty}
			</div>
		);
	}

	return (
		<div className="flex flex-1 flex-col overflow-y-auto">
			{paused ? (
				<div className="mb-0.5 flex items-center justify-between gap-2 rounded-lg bg-amber-500/10 py-1 pr-1 pl-2.5">
					<span className="min-w-0 flex-1 truncate text-[11px] leading-snug text-amber-600 dark:text-amber-400">
						{paused.label}
					</span>
					<button
						type="button"
						onClick={paused.onResume}
						className="shrink-0 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 transition-colors hover:bg-amber-500/25 dark:text-amber-300"
					>
						{paused.resumeLabel}
					</button>
				</div>
			) : null}
			<Reorder.Group
				axis="y"
				values={reorderValues}
				onReorder={(next) => onReorder(next.map((item) => item.id))}
				className="flex flex-col gap-0.5"
			>
				{reorderValues.map((item) => (
					<QueueItemRow
						key={item.id}
						item={item}
						sendNowTitle={labels.sendNow}
						editTitle={labels.edit}
						deleteTitle={labels.delete}
						onSendNow={onSendNow}
						onEdit={onEdit}
						onRemove={onRemove}
					/>
				))}
			</Reorder.Group>
		</div>
	);
}

function QueueItemRow({
	item,
	sendNowTitle,
	editTitle,
	deleteTitle,
	onSendNow,
	onEdit,
	onRemove,
}: {
	item: QueueCardItem;
	sendNowTitle: string;
	editTitle?: string;
	deleteTitle: string;
	onSendNow: (id: string) => void;
	onEdit?: (id: string) => void;
	onRemove: (id: string) => void;
}): JSX.Element {
	const dragControls = useDragControls();
	const isCompaction = item.kind === "context_compaction";
	const canSendNow = !isCompaction && item.canSendNow !== false;
	const canEdit = !isCompaction && Boolean(onEdit && editTitle);

	return (
		<Reorder.Item
			value={item}
			dragListener={false}
			dragControls={dragControls}
			initial={{ opacity: 0, height: 0 }}
			animate={{ opacity: 1, height: "auto" }}
			exit={{ opacity: 0, height: 0 }}
			transition={{ duration: 0.15 }}
			className="flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 transition-colors hover:bg-foreground/[0.05]"
		>
			<button
				type="button"
				onPointerDown={(e) => dragControls.start(e)}
				className="flex h-6 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground/50 transition-colors hover:text-muted-foreground active:cursor-grabbing"
			>
				<span className="icon-[solar--hamburger-menu-linear] h-3.5 w-3.5" aria-hidden="true" />
			</button>
			<div
				title={item.displayText}
				className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12px] leading-snug text-foreground"
			>
				{isCompaction ? (
					<span className="h-3.5 w-3.5 shrink-0 rounded-full border border-primary" aria-hidden="true" />
				) : null}
				<span className="truncate">{item.displayText}</span>
			</div>
			<ButtonGroup blur={false} shape="square" variant="flat" className="shrink-0">
				{canSendNow ? (
					<ButtonGroupItem
						title={sendNowTitle}
						aria-label={sendNowTitle}
						icon={<span className="icon-[solar--arrow-up-linear] size-3.5" aria-hidden="true" />}
						className="size-6 hover:text-primary"
						onClick={() => onSendNow(item.id)}
					/>
				) : null}
				{canEdit && onEdit && editTitle ? (
					<ButtonGroupItem
						title={editTitle}
						aria-label={editTitle}
						icon={<span className="icon-[solar--pen-2-linear] size-3.5" aria-hidden="true" />}
						className="size-6"
						onClick={() => onEdit(item.id)}
					/>
				) : null}
				<ButtonGroupItem
					title={deleteTitle}
					aria-label={deleteTitle}
					icon={<span className="icon-[solar--trash-bin-trash-linear] size-3.5" aria-hidden="true" />}
					className="size-6 hover:text-destructive"
					onClick={() => onRemove(item.id)}
				/>
			</ButtonGroup>
		</Reorder.Item>
	);
}
