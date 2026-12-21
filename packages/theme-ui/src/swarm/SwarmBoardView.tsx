import { useVirtualizer } from "@tanstack/react-virtual";
import { cn } from "@vetta-org/ui/utils";
import { type JSX, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ScrollFade } from "../shared/ScrollFade";
import { PixelBee } from "./PixelBee";
import { SWARM_COORDINATOR_COLOR, swarmWorkerColor } from "./pixel-bee-data";
import { memberDisplayName, type SwarmLabels, swarmStatusText } from "./swarm-labels";
import {
	SWARM_COORDINATOR_ID,
	type SwarmMemberId,
	type SwarmPostIntent,
	type SwarmPostView,
	type SwarmViewModel,
	type SwarmWorkerView,
	swarmRoster,
	visibleBeeState,
} from "./swarm-view-model";
import "./swarm.css";

/** Longer posts fold to this many lines until clicked. */
export const SWARM_POST_FOLD_LINES = 6;
const ESTIMATED_POST_HEIGHT = 56;
const PIN_BOTTOM_TOLERANCE_PX = 24;
const VIRTUAL_INITIAL_RECT = { width: 400, height: 480 } as const;

export interface SwarmBoardViewProps {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	/** A click on a roster row: open that worker's record. */
	readonly onOpenWorker: (id: SwarmMemberId) => void;
	readonly className?: string;
}

/** The board: who is in the swarm above, what they said to each other below. */
export function SwarmBoardView({ model, labels, onOpenWorker, className }: SwarmBoardViewProps): JSX.Element {
	const workersById = useMemo(() => new Map(model.workers.map((worker) => [worker.id, worker])), [model.workers]);
	return (
		<div className={cn("swarm-surface flex min-h-0 flex-1 flex-col", className)}>
			<SwarmRosterView
				workers={model.workers}
				paused={model.paused}
				ended={model.ended}
				labels={labels}
				onOpenWorker={onOpenWorker}
			/>
			<SwarmPostFeed posts={model.posts} workersById={workersById} labels={labels} />
		</div>
	);
}

function SwarmRosterView({
	workers,
	paused,
	ended,
	labels,
	onOpenWorker,
}: {
	readonly workers: readonly SwarmWorkerView[];
	readonly paused: boolean;
	/** An ended swarm has nobody active: the retired group starts open so the roster is not empty. */
	readonly ended: boolean;
	readonly labels: SwarmLabels;
	readonly onOpenWorker: (id: SwarmMemberId) => void;
}): JSX.Element {
	const roster = useMemo(() => swarmRoster(workers), [workers]);
	const [retiredOpen, setRetiredOpen] = useState(ended);
	return (
		<div role="list" className="flex max-h-[45%] shrink-0 flex-col gap-0.5 overflow-y-auto px-2.5 pt-1 pb-2.5">
			{roster.active.map((worker) => (
				<RosterRow key={worker.id} worker={worker} paused={paused} labels={labels} onOpen={onOpenWorker} />
			))}
			{roster.retired.length > 0 ? (
				<>
					<button
						type="button"
						aria-expanded={retiredOpen}
						onClick={() => setRetiredOpen((open) => !open)}
						className="flex items-center gap-1 self-start rounded-md px-2 pt-2 pb-0.5 text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
					>
						<span
							aria-hidden
							className={cn(
								"icon-[solar--alt-arrow-right-linear] size-3 transition-transform",
								retiredOpen && "rotate-90",
							)}
						/>
						{labels.retiredGroup(roster.retired.length)}
					</button>
					{retiredOpen
						? roster.retired.map((worker) => (
								<RosterRow key={worker.id} worker={worker} paused={paused} labels={labels} onOpen={onOpenWorker} />
							))
						: null}
				</>
			) : null}
		</div>
	);
}

function RosterRow({
	worker,
	paused,
	labels,
	onOpen,
}: {
	readonly worker: SwarmWorkerView;
	readonly paused: boolean;
	readonly labels: SwarmLabels;
	readonly onOpen: (id: SwarmMemberId) => void;
}): JSX.Element {
	const state = visibleBeeState(worker, paused);
	const text = swarmStatusText(worker, paused, labels);
	const name = memberDisplayName(worker.name);
	const color = state === "retired" ? "var(--muted-foreground)" : swarmWorkerColor(worker.dispatchIndex);
	const todo = worker.todo;
	return (
		<button
			type="button"
			role="listitem"
			data-worker={worker.id}
			data-state={state}
			onClick={() => onOpen(worker.id)}
			className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg px-2 py-[5px] text-left outline-none transition-colors hover:bg-foreground/[0.05] focus-visible:bg-foreground/[0.05]"
		>
			<PixelBee
				kind="worker"
				color={swarmWorkerColor(worker.dispatchIndex)}
				state={state}
				size={28}
				label={labels.beeName(name, text.state, text.detail)}
			/>
			<div className="min-w-0">
				<div className="truncate font-mono text-[12px] font-medium text-foreground">{name}</div>
				{todo && todo.total > 0 ? (
					<div
						role="progressbar"
						aria-label={labels.todo(todo.done, todo.total)}
						aria-valuemin={0}
						aria-valuemax={todo.total}
						aria-valuenow={todo.done}
						className="relative mt-1 h-[3px] w-full overflow-hidden bg-foreground/[0.08]"
					>
						<i
							className="absolute inset-y-0 left-0 w-full origin-left"
							style={{ background: color, transform: `scaleX(${Math.min(1, todo.done / todo.total)})` }}
						/>
					</div>
				) : null}
			</div>
			<div className="min-w-0 max-w-[160px] text-right">
				<div data-status-text className="text-[12px] font-medium whitespace-nowrap text-foreground">
					{text.state}
				</div>
				{text.detail ? (
					<div data-status-detail className="truncate text-[11px] text-muted-foreground" title={text.detail}>
						{text.detail}
					</div>
				) : null}
			</div>
		</button>
	);
}

const INTENT_CLASS: Readonly<Record<SwarmPostIntent, string>> = {
	question: "text-amber-500",
	reply: "text-emerald-500",
	inform: "text-muted-foreground",
};

/**
 * Virtualized post stream. While the reader sits at the bottom new posts scroll into view; once they
 * scroll up, new posts collect behind a 「N 条新消息」 button instead of yanking the view.
 */
function SwarmPostFeed({
	posts,
	workersById,
	labels,
}: {
	readonly posts: readonly SwarmPostView[];
	readonly workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>;
	readonly labels: SwarmLabels;
}): JSX.Element {
	const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
	const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set());
	const [unseen, setUnseen] = useState(0);
	const atBottomRef = useRef(true);
	const seenCountRef = useRef(posts.length);

	const virtualizer = useVirtualizer({
		count: posts.length,
		getScrollElement: () => scrollEl,
		estimateSize: () => ESTIMATED_POST_HEIGHT,
		measureElement: (element) => element.getBoundingClientRect().height || ESTIMATED_POST_HEIGHT,
		getItemKey: (index) => posts[index]?.seq ?? index,
		overscan: 8,
		initialRect: VIRTUAL_INITIAL_RECT,
		useFlushSync: false,
	});

	const scrollToBottom = useCallback(() => {
		if (posts.length > 0) virtualizer.scrollToIndex(posts.length - 1, { align: "end" });
		atBottomRef.current = true;
		setUnseen(0);
	}, [posts.length, virtualizer]);

	// Start at the newest post.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only once the scroller exists.
	useLayoutEffect(() => {
		if (scrollEl) scrollToBottom();
	}, [scrollEl]);

	useEffect(() => {
		const added = posts.length - seenCountRef.current;
		seenCountRef.current = posts.length;
		if (added <= 0) return;
		if (atBottomRef.current) scrollToBottom();
		else setUnseen((count) => count + added);
	}, [posts.length, scrollToBottom]);

	const onScroll = useCallback((element: HTMLDivElement) => {
		const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight <= PIN_BOTTOM_TOLERANCE_PX;
		atBottomRef.current = atBottom;
		if (atBottom) setUnseen(0);
	}, []);

	if (posts.length === 0) {
		return (
			<div className="flex min-h-0 flex-1 items-center justify-center px-6 text-[12px] text-muted-foreground">
				{labels.emptyBoard}
			</div>
		);
	}

	return (
		<div className="relative flex min-h-0 flex-1 flex-col">
			<ScrollFade
				edges="both"
				fadeSize={20}
				onScrollRef={setScrollEl}
				data-post-feed
				onScroll={(event) => onScroll(event.currentTarget)}
				className="min-h-0 flex-1 overflow-y-auto px-3.5 pb-3.5"
				style={{ overflowAnchor: "none" }}
			>
				<div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
					{virtualizer.getVirtualItems().map((row) => {
						const post = posts[row.index]!;
						return (
							<div
								key={row.key}
								data-index={row.index}
								ref={virtualizer.measureElement}
								className="absolute top-0 left-0 w-full pt-3"
								style={{ transform: `translateY(${row.start}px)` }}
							>
								<SwarmPost
									post={post}
									workersById={workersById}
									labels={labels}
									expanded={expanded.has(post.seq)}
									onToggle={() =>
										setExpanded((current) => {
											const next = new Set(current);
											if (!next.delete(post.seq)) next.add(post.seq);
											return next;
										})
									}
								/>
							</div>
						);
					})}
				</div>
			</ScrollFade>
			{unseen > 0 ? (
				<button
					type="button"
					data-new-posts
					onClick={scrollToBottom}
					className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-popover px-3 py-1 text-[12px] text-popover-foreground shadow-md outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring"
				>
					<span aria-hidden className="icon-[solar--alt-arrow-down-linear] size-3.5" />
					{labels.newPosts(unseen)}
				</button>
			) : null}
		</div>
	);
}

function memberName(id: SwarmMemberId, workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>, labels: SwarmLabels) {
	if (id === SWARM_COORDINATOR_ID) return labels.coordinator;
	return memberDisplayName(workersById.get(id)?.name ?? id);
}

function isLongPost(text: string): boolean {
	let lines = 1;
	for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10 && ++lines > SWARM_POST_FOLD_LINES) return true;
	// A single paragraph long enough to wrap past six lines in a narrow panel.
	return text.length > SWARM_POST_FOLD_LINES * 60;
}

function SwarmPost({
	post,
	workersById,
	labels,
	expanded,
	onToggle,
}: {
	readonly post: SwarmPostView;
	readonly workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>;
	readonly labels: SwarmLabels;
	readonly expanded: boolean;
	readonly onToggle: () => void;
}): JSX.Element {
	if (post.kind === "system") {
		return (
			<div data-post={post.seq} data-system className="pl-[29px] text-[12px] text-muted-foreground">
				#{post.seq} · {labels.system(post.event)}
			</div>
		);
	}
	const fromCoordinator = post.from === SWARM_COORDINATOR_ID;
	const author = workersById.get(post.from);
	const long = isLongPost(post.text);
	return (
		<div data-post={post.seq} className="grid grid-cols-[20px_minmax(0,1fr)] gap-[9px]">
			<PixelBee
				kind={fromCoordinator ? "queen" : "worker"}
				color={fromCoordinator ? SWARM_COORDINATOR_COLOR : swarmWorkerColor(author?.dispatchIndex ?? 0)}
				size={20}
				className="mt-px"
			/>
			<div className="min-w-0">
				<div className="flex flex-wrap items-baseline gap-1.5 text-[12px] text-muted-foreground">
					<b className="font-mono text-[12px] font-semibold text-foreground">
						{memberName(post.from, workersById, labels)}
					</b>
					<span data-intent={post.intent} className={INTENT_CLASS[post.intent]}>
						{labels.intent[post.intent]}
					</span>
					{post.to.length > 0 ? (
						<span className="min-w-0 truncate">
							→ {post.to.map((id) => memberName(id, workersById, labels)).join(" ")}
						</span>
					) : null}
					<span className="ml-auto tabular-nums">#{post.seq}</span>
				</div>
				<div
					data-post-body
					data-folded={long && !expanded ? "" : undefined}
					className={cn(
						"mt-px text-[13px] leading-[1.45] break-words whitespace-pre-wrap text-foreground",
						long && !expanded && "line-clamp-6",
					)}
				>
					{post.text}
				</div>
				{long ? (
					<button
						type="button"
						onClick={onToggle}
						className="mt-0.5 text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:underline"
					>
						{expanded ? labels.showLess : labels.showMore}
					</button>
				) : null}
			</div>
		</div>
	);
}
