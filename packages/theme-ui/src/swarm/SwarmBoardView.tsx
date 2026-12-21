import { useVirtualizer } from "@tanstack/react-virtual";
import { cn } from "@vetta-org/ui/utils";
import { type JSX, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ScrollFade } from "../shared/ScrollFade";
import { PixelBee } from "./PixelBee";
import { SWARM_COORDINATOR_COLOR, swarmWorkerColor } from "./pixel-bee-data";
import { memberDisplayName, type SwarmLabels, swarmStatusText } from "./swarm-labels";
import {
	coordinatorBeeState,
	SWARM_COORDINATOR_ID,
	type SwarmCallout,
	type SwarmMemberId,
	type SwarmPostIntent,
	type SwarmPostView,
	type SwarmViewModel,
	type SwarmWorkerView,
	visibleBeeState,
} from "./swarm-view-model";
import "./swarm.css";

/** Longer posts fold to this many lines until clicked. */
export const SWARM_POST_FOLD_LINES = 6;
const ESTIMATED_POST_HEIGHT = 64;
const PIN_BOTTOM_TOLERANCE_PX = 24;
const VIRTUAL_INITIAL_RECT = { width: 400, height: 480 } as const;
const RETIRED_COLOR = "var(--muted-foreground)";

export interface SwarmBoardViewProps {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	/** A click on a worker's avatar: open that worker's record. */
	readonly onOpenWorker: (id: SwarmMemberId) => void;
	readonly className?: string;
}

/** The board as a chat room: who is in it along the top, what they said to each other below. */
export function SwarmBoardView({ model, labels, onOpenWorker, className }: SwarmBoardViewProps): JSX.Element {
	const workersById = useMemo(() => new Map(model.workers.map((worker) => [worker.id, worker])), [model.workers]);
	return (
		<div className={cn("swarm-surface flex min-h-0 flex-1 flex-col", className)}>
			<SwarmMemberStrip model={model} labels={labels} onOpenWorker={onOpenWorker} />
			<SwarmPostFeed posts={model.posts} callouts={model.callouts} workersById={workersById} labels={labels} />
		</div>
	);
}

/** Live workers in the order they were dispatched, then retired ones, so a state change never reorders the row. */
function stripOrder(workers: readonly SwarmWorkerView[]): SwarmWorkerView[] {
	const byDispatch = [...workers].sort((a, b) => a.dispatchIndex - b.dispatchIndex);
	return [
		...byDispatch.filter((worker) => worker.status.kind !== "retired"),
		...byDispatch.filter((worker) => worker.status.kind === "retired"),
	];
}

/**
 * The members as a row of avatars: the queen first, then every worker with its state under its name.
 * It scrolls sideways without a scrollbar: the edges fade while more lies beyond, and the wheel scrolls it.
 */
function SwarmMemberStrip({
	model,
	labels,
	onOpenWorker,
}: {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	readonly onOpenWorker: (id: SwarmMemberId) => void;
}): JSX.Element {
	const [row, setRow] = useState<HTMLDivElement | null>(null);
	const workers = useMemo(() => stripOrder(model.workers), [model.workers]);

	// A vertical wheel moves the row sideways; once it cannot scroll, the wheel goes back to the page.
	useEffect(() => {
		if (!row) return;
		const onWheel = (event: WheelEvent) => {
			if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
			const max = row.scrollWidth - row.clientWidth;
			if (max <= 0) return;
			const next = Math.min(max, Math.max(0, row.scrollLeft + event.deltaY));
			if (next === row.scrollLeft) return;
			event.preventDefault();
			row.scrollLeft = next;
		};
		row.addEventListener("wheel", onWheel, { passive: false });
		return () => row.removeEventListener("wheel", onWheel);
	}, [row]);

	const queenState = coordinatorBeeState(model.coordinator, model.paused);
	const queenStatus = model.paused ? labels.state.paused : labels.coordinatorState[model.coordinator.state];
	return (
		<ScrollFade
			axis="x"
			edges="both"
			fadeSize={24}
			onScrollRef={setRow}
			role="list"
			data-member-strip
			className="flex shrink-0 gap-1 overflow-x-auto px-3 pt-1 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
		>
			<div role="listitem" data-member={SWARM_COORDINATOR_ID} data-state={queenState} className={AVATAR_CLASS}>
				<PixelBee
					kind="queen"
					color={SWARM_COORDINATOR_COLOR}
					state={queenState}
					size={30}
					label={labels.beeName(labels.coordinator, queenStatus, null)}
				/>
				<span className={AVATAR_NAME_CLASS}>{labels.coordinator}</span>
				<span data-status-text className={AVATAR_STATUS_CLASS}>
					{queenStatus}
				</span>
			</div>
			{workers.map((worker) => (
				<WorkerAvatar key={worker.id} worker={worker} paused={model.paused} labels={labels} onOpen={onOpenWorker} />
			))}
		</ScrollFade>
	);
}

const AVATAR_CLASS = "flex w-[68px] shrink-0 flex-col items-center gap-0.5 rounded-lg px-1 pt-1.5 pb-1 text-center";
const AVATAR_NAME_CLASS = "mt-0.5 w-full truncate font-mono text-[11px] font-medium text-foreground";
const AVATAR_STATUS_CLASS = "w-full truncate text-[10.5px] text-muted-foreground";

function WorkerAvatar({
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
	const description = labels.beeName(name, text.state, text.detail);
	return (
		<button
			type="button"
			role="listitem"
			data-worker={worker.id}
			data-state={state}
			title={description}
			onClick={() => onOpen(worker.id)}
			className={cn(
				AVATAR_CLASS,
				"outline-none transition-colors hover:bg-foreground/[0.05] focus-visible:bg-foreground/[0.05]",
				state === "retired" && "opacity-60",
			)}
		>
			<PixelBee kind="worker" color={swarmWorkerColor(worker.dispatchIndex)} state={state} size={30} label={description} />
			<span className={AVATAR_NAME_CLASS}>{name}</span>
			<span
				data-status-text
				className={cn(AVATAR_STATUS_CLASS, state === "blocked" && "text-destructive")}
			>
				{text.state}
			</span>
		</button>
	);
}

const INTENT_CLASS: Readonly<Record<SwarmPostIntent, string>> = {
	question: "text-amber-500",
	reply: "text-emerald-500",
	inform: "text-muted-foreground",
};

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
}: {
	readonly posts: readonly SwarmPostView[];
	readonly callouts: readonly SwarmCallout[];
	readonly workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>;
	readonly labels: SwarmLabels;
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
						const previous = row.index > 0 ? posts[row.index - 1] : undefined;
						// Consecutive messages from one member read as one turn: name and avatar once.
						const continues =
							post.kind === "message" && previous?.kind === "message" && previous.from === post.from;
						return (
							<div
								key={row.key}
								data-index={row.index}
								ref={virtualizer.measureElement}
								className={cn("absolute top-0 left-0 w-full", continues ? "pt-1" : "pt-3")}
								style={{ transform: `translateY(${row.start}px)` }}
							>
								<SwarmPost
									post={post}
									continues={continues}
									awaiting={awaiting.get(post.seq) ?? NO_TARGETS}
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

const NO_TARGETS: readonly SwarmMemberId[] = [];

function memberName(id: SwarmMemberId, workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>, labels: SwarmLabels) {
	if (id === SWARM_COORDINATOR_ID) return labels.coordinator;
	return memberDisplayName(workersById.get(id)?.name ?? id);
}

function mentionName(id: SwarmMemberId, workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>, labels: SwarmLabels) {
	return id === SWARM_COORDINATOR_ID ? `@${labels.coordinator}` : memberName(id, workersById, labels);
}

function memberColor(id: SwarmMemberId, workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>): string {
	if (id === SWARM_COORDINATOR_ID) return SWARM_COORDINATOR_COLOR;
	const worker = workersById.get(id);
	if (!worker || worker.status.kind === "retired") return RETIRED_COLOR;
	return swarmWorkerColor(worker.dispatchIndex);
}

function isLongPost(text: string): boolean {
	let lines = 1;
	for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10 && ++lines > SWARM_POST_FOLD_LINES) return true;
	// A single paragraph long enough to wrap past six lines in a narrow panel.
	return text.length > SWARM_POST_FOLD_LINES * 60;
}

function SwarmPost({
	post,
	continues,
	awaiting,
	workersById,
	labels,
	expanded,
	onToggle,
}: {
	readonly post: SwarmPostView;
	/** The previous post is from the same member: no avatar or name. */
	readonly continues: boolean;
	readonly awaiting: readonly SwarmMemberId[];
	readonly workersById: ReadonlyMap<SwarmMemberId, SwarmWorkerView>;
	readonly labels: SwarmLabels;
	readonly expanded: boolean;
	readonly onToggle: () => void;
}): JSX.Element {
	if (post.kind === "system") {
		return (
			<div data-post={post.seq} data-system className="flex justify-center px-6">
				<span className="max-w-full rounded-full bg-foreground/[0.04] px-2.5 py-0.5 text-center text-[11px] text-muted-foreground">
					{labels.system(post.event)}
				</span>
			</div>
		);
	}
	const fromQueen = post.from === SWARM_COORDINATOR_ID;
	const author = workersById.get(post.from);
	const long = isLongPost(post.text);
	return (
		<div data-post={post.seq} className="grid grid-cols-[26px_minmax(0,1fr)] gap-2">
			{continues ? (
				<span aria-hidden />
			) : (
				<PixelBee
					kind={fromQueen ? "queen" : "worker"}
					color={fromQueen ? SWARM_COORDINATOR_COLOR : swarmWorkerColor(author?.dispatchIndex ?? 0)}
					size={26}
				/>
			)}
			<div className="flex min-w-0 flex-col items-start">
				{continues ? null : (
					<b data-post-author className="font-mono text-[12px] font-semibold text-foreground">
						{memberName(post.from, workersById, labels)}
					</b>
				)}
				<div
					data-bubble
					className={cn(
						"mt-1 max-w-full rounded-2xl rounded-tl-md px-3 py-2",
						fromQueen ? "bg-amber-500/[0.10]" : "bg-foreground/[0.05]",
					)}
				>
					<div className="mb-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[12px]">
						<span data-intent={post.intent} className={cn("font-medium", INTENT_CLASS[post.intent])}>
							{labels.intent[post.intent]}
						</span>
						{post.to.map((id) => (
							<span key={id} data-mention={id} className="font-mono font-medium" style={{ color: memberColor(id, workersById) }}>
								{mentionName(id, workersById, labels)}
							</span>
						))}
					</div>
					<div
						data-post-body
						data-folded={long && !expanded ? "" : undefined}
						className={cn(
							"text-[13px] leading-[1.45] break-words whitespace-pre-wrap text-foreground",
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
				{awaiting.length > 0 ? (
					<span data-awaiting className="mt-1 text-[11px] text-muted-foreground">
						{labels.awaitingReply(awaiting.map((id) => mentionName(id, workersById, labels)).join(" "))}
					</span>
				) : null}
			</div>
		</div>
	);
}
