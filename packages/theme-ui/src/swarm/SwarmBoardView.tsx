import { useVirtualizer } from "@tanstack/react-virtual";
import { cn } from "@vetta-org/ui/utils";
import { type JSX, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ScrollFade } from "../shared/ScrollFade";
import { PixelBee } from "./PixelBee";
import { beeTextColor, SWARM_COORDINATOR_COLOR, swarmWorkerColor } from "./pixel-bee-data";
import { SwarmMarkdown } from "./SwarmMarkdown";
import { memberDisplayName, type SwarmLabels } from "./swarm-labels";
import {
	SWARM_COORDINATOR_ID,
	type SwarmCallout,
	type SwarmMemberId,
	type SwarmPostView,
	type SwarmViewModel,
	type SwarmWorkerView,
} from "./swarm-view-model";
import "./swarm.css";

const ESTIMATED_POST_HEIGHT = 64;
const PIN_BOTTOM_TOLERANCE_PX = 24;
const VIRTUAL_INITIAL_RECT = { width: 400, height: 480 } as const;

export interface SwarmBoardViewProps {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	/** A click on a worker's name: open that worker's record. */
	readonly onOpenWorker: (id: SwarmMemberId) => void;
	readonly className?: string;
}

/** The board: what the members said to each other, oldest first. */
export function SwarmBoardView({ model, labels, onOpenWorker, className }: SwarmBoardViewProps): JSX.Element {
	const workersById = useMemo(() => new Map(model.workers.map((worker) => [worker.id, worker])), [model.workers]);
	return (
		<div className={cn("swarm-surface flex min-h-0 flex-1 flex-col", className)}>
			<SwarmPostFeed
				posts={model.posts}
				callouts={model.callouts}
				workersById={workersById}
				labels={labels}
				onOpenWorker={onOpenWorker}
			/>
		</div>
	);
}

/**
 * For each question post, the targets that have not started on it yet: a member's question to a
 * target stays open (a callout) until the target starts on it, and only the latest such post shows it.
 */
function awaitingTargets(
	posts: readonly SwarmPostView[],
	callouts: readonly SwarmCallout[],
): ReadonlyMap<number, readonly SwarmMemberId[]> {
	const open = new Set(
		callouts.filter((callout) => callout.intent === "question").map((callout) => `${callout.from}\n${callout.to}`),
	);
	const latest = new Map<string, number>();
	if (open.size === 0) return new Map();
	for (const post of posts) {
		if (post.kind !== "message" || post.intent !== "question") continue;
		for (const to of post.to) {
			const key = `${post.from}\n${to}`;
			if (open.has(key)) latest.set(key, post.seq);
		}
	}
	const bySeq = new Map<number, SwarmMemberId[]>();
	for (const [key, seq] of latest) {
		const to = key.slice(key.indexOf("\n") + 1);
		bySeq.set(seq, [...(bySeq.get(seq) ?? []), to]);
	}
	return bySeq;
}

/**
 * Virtualized post stream. While the reader sits at the bottom new posts scroll into view; once they
 * scroll up, new posts collect behind a 「N 条新消息」 button instead of yanking the view.
 */
function SwarmPostFeed({
	posts,
	callouts,
	workersById,
	labels,
	onOpenWorker,
}: {
	readonly posts: readonly SwarmPostView[];
	readonly callouts: readonly SwarmCallout[];
	readonly workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>;
	readonly labels: SwarmLabels;
	readonly onOpenWorker: (id: SwarmMemberId) => void;
}): JSX.Element {
	const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
	const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set());
	const [unseen, setUnseen] = useState(0);
	const atBottomRef = useRef(true);
	const seenCountRef = useRef(posts.length);
	const awaiting = useMemo(() => awaitingTargets(posts, callouts), [posts, callouts]);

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
								className={cn("absolute top-0 left-0 w-full", row.index === 0 ? "pt-2" : "pt-6")}
								style={{ transform: `translateY(${row.start}px)` }}
							>
								<SwarmPost
									post={post}
									awaiting={awaiting.get(post.seq) ?? NO_TARGETS}
									workersById={workersById}
									labels={labels}
									onOpenWorker={onOpenWorker}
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

const NO_TARGETS: readonly SwarmMemberId[] = [];

function memberName(id: SwarmMemberId, workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>, labels: SwarmLabels) {
	if (id === SWARM_COORDINATOR_ID) return labels.coordinator;
	return memberDisplayName(workersById.get(id)?.name ?? id);
}

function mentionName(id: SwarmMemberId, workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>, labels: SwarmLabels) {
	return id === SWARM_COORDINATOR_ID ? `@${labels.coordinator}` : memberName(id, workersById, labels);
}

/** A member keeps its bee's colour on the board after it retires: the colour says who spoke, not its state. */
function memberColor(id: SwarmMemberId, workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>): string {
	if (id === SWARM_COORDINATOR_ID) return beeTextColor(SWARM_COORDINATOR_COLOR);
	const worker = workersById.get(id);
	return worker ? beeTextColor(swarmWorkerColor(worker.dispatchIndex)) : "var(--muted-foreground)";
}

function SwarmPost({
	post,
	awaiting,
	workersById,
	labels,
	onOpenWorker,
	expanded,
	onToggle,
}: {
	readonly post: SwarmPostView;
	readonly awaiting: readonly SwarmMemberId[];
	readonly workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>;
	readonly labels: SwarmLabels;
	readonly onOpenWorker: (id: SwarmMemberId) => void;
	readonly expanded: boolean;
	readonly onToggle: () => void;
}): JSX.Element {
	if (post.kind === "system") {
		return (
			<div data-post={post.seq} data-system className="pl-[30px] text-[12px] text-muted-foreground">
				{labels.system(post.event)}
			</div>
		);
	}
	const fromQueen = post.from === SWARM_COORDINATOR_ID;
	const author = workersById.get(post.from);
	const authorName = memberName(post.from, workersById, labels);
	const authorStyle = { color: memberColor(post.from, workersById) };
	return (
		<div data-post={post.seq} className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-2 gap-y-1">
			<PixelBee
				kind={fromQueen ? "queen" : "worker"}
				color={fromQueen ? SWARM_COORDINATOR_COLOR : swarmWorkerColor(author?.dispatchIndex ?? 0)}
				size={22}
			/>
			<div data-post-header className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[12px] leading-[22px]">
				{author ? (
					<button
						type="button"
						data-post-author
						onClick={() => onOpenWorker(author.id)}
						className="font-mono font-semibold outline-none hover:underline focus-visible:underline"
						style={authorStyle}
					>
						{authorName}
					</button>
				) : (
					<b data-post-author className="font-mono font-semibold" style={authorStyle}>
						{authorName}
					</b>
				)}
				<span data-intent={post.intent} className="text-muted-foreground">
					{labels.intent[post.intent]}
				</span>
				{post.to.map((id) => (
					<span key={id} data-mention={id} className="font-mono font-medium" style={{ color: memberColor(id, workersById) }}>
						{mentionName(id, workersById, labels)}
					</span>
				))}
			</div>
			<div className="col-start-2 flex min-w-0 flex-col">
				<SwarmMarkdown text={post.text} labels={labels} expanded={expanded} onToggle={onToggle} />
				{awaiting.length > 0 ? (
					<span data-awaiting className="mt-1 text-[11px] text-muted-foreground">
						{labels.awaitingReply(awaiting.map((id) => mentionName(id, workersById, labels)).join(" "))}
					</span>
				) : null}
			</div>
		</div>
	);
}
