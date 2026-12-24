import { Virtualizer } from "@pierre/diffs/react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Diffs are fetched this far before they scroll into view. */
const LOAD_MARGIN = "800px 0px";
/** A file counts as the current one once its header is within this distance of the top. */
const CURRENT_SLACK = 48;

export interface DiffStackItem {
	/** Unique in the stack; a path can appear twice (staged and unstaged). */
	key: string;
}

/** Everything the user can do to scroll by themselves, which ends a pending jump. */
const USER_SCROLL_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Every file of a change set under one another in a single scroll area.
 *
 * Picking a file scrolls to it; scrolling reports back which file is on screen.
 * Sections render cheaply until they come near (`near`), so a change set with
 * hundreds of files does not run hundreds of `git diff`s; within a section the
 * diff itself is virtualized against this same scroll area.
 */
export function DiffStack<T extends DiffStackItem>({
	items,
	activeKey,
	focusToken = 0,
	onActiveChange,
	header,
	renderItem,
}: {
	items: readonly T[];
	activeKey: string | null;
	/** Bump to scroll to `activeKey` even if it is already the current file. */
	focusToken?: number;
	onActiveChange: (key: string) => void;
	/** Scrolls along above the first file. */
	header?: ReactNode;
	renderItem: (item: T, state: { active: boolean; near: boolean }) => ReactNode;
}): JSX.Element {
	const contentRef = useRef<HTMLDivElement>(null);
	const sections = useRef(new Map<string, HTMLElement>());
	const [near, setNear] = useState<ReadonlySet<string>>(new Set());
	const itemsRef = useRef(items);
	itemsRef.current = items;
	const onActiveChangeRef = useRef(onActiveChange);
	onActiveChangeRef.current = onActiveChange;

	const scrollRoot = useCallback(() => contentRef.current?.closest<HTMLElement>(".git-diff-scroll") ?? null, []);

	/**
	 * The file a jump is heading for. Diffs above it are still loading when the
	 * jump starts and push it down as they arrive, so the jump is redone on every
	 * size change until the user scrolls.
	 */
	const pinned = useRef<string | null>(null);
	/** The file last named by either side, to tell our own report from a new pick. */
	const current = useRef<string | null>(null);

	const align = useCallback(() => {
		const root = scrollRoot();
		const target = pinned.current ? sections.current.get(pinned.current) : undefined;
		if (!root || !target) return;
		const delta = target.getBoundingClientRect().top - root.getBoundingClientRect().top;
		if (Math.abs(delta) >= 1) root.scrollTop += delta;
	}, [scrollRoot]);

	const mounted = useRef(false);
	const lastToken = useRef(focusToken);
	useLayoutEffect(() => {
		const firstRun = !mounted.current;
		const asked = lastToken.current !== focusToken;
		mounted.current = true;
		lastToken.current = focusToken;
		if (!activeKey || (!asked && current.current === activeKey)) return;
		current.current = activeKey;
		// 默认选中的第一个文件本来就在最上面；跳过去反而会把它上方的提交说明滚走。
		if (firstRun && itemsRef.current[0]?.key === activeKey) return;
		pinned.current = activeKey;
		align();
	}, [activeKey, focusToken, align]);

	useEffect(() => {
		const root = scrollRoot();
		const content = contentRef.current;
		if (!root || !content) return;

		const release = (): void => {
			pinned.current = null;
		};
		let frame = 0;
		const report = (): void => {
			frame = 0;
			markTitle();
			if (pinned.current) return;
			const top = root.getBoundingClientRect().top + CURRENT_SLACK;
			const list = itemsRef.current;
			// 段落自上而下排列：二分找最后一个已经越过顶端的。
			let lo = 0;
			let hi = list.length - 1;
			while (lo < hi) {
				const mid = (lo + hi + 1) >> 1;
				const el = sections.current.get(list[mid]?.key ?? "");
				if (el && el.getBoundingClientRect().top <= top) lo = mid;
				else hi = mid - 1;
			}
			const key = list[lo]?.key;
			if (!key || key === current.current) return;
			current.current = key;
			onActiveChangeRef.current(key);
		};
		// 顶端是不是文件标题：滚动条占的那一条要跟着标题的底色，见 style.css。
		const markTitle = (): void => {
			const first = content.querySelector("[data-diff-key]");
			root.toggleAttribute("data-title-on-top", !!first && first.getBoundingClientRect().top <= root.getBoundingClientRect().top + 1);
		};
		const onScroll = (): void => {
			if (!frame) frame = requestAnimationFrame(report);
		};
		const observer = new ResizeObserver(() => {
			align();
			markTitle();
		});
		observer.observe(content);
		markTitle();
		root.addEventListener("scroll", onScroll, { passive: true });
		for (const type of USER_SCROLL_EVENTS) root.addEventListener(type, release, { passive: true });
		return () => {
			observer.disconnect();
			root.removeEventListener("scroll", onScroll);
			for (const type of USER_SCROLL_EVENTS) root.removeEventListener(type, release);
			if (frame) cancelAnimationFrame(frame);
		};
	}, [scrollRoot, align]);

	const itemKeys = items.map((item) => item.key).join("\n");
	// biome-ignore lint/correctness/useExhaustiveDependencies: itemKeys stands for the set of observed sections.
	useEffect(() => {
		const root = scrollRoot();
		if (!root) return;
		const observer = new IntersectionObserver(
			(entries) =>
				setNear((prev) => {
					const next = new Set(prev);
					for (const { target, isIntersecting } of entries) {
						const key = (target as HTMLElement).dataset.diffKey ?? "";
						if (isIntersecting) next.add(key);
						else next.delete(key);
					}
					return next;
				}),
			{ root, rootMargin: LOAD_MARGIN },
		);
		for (const el of sections.current.values()) observer.observe(el);
		return () => observer.disconnect();
	}, [scrollRoot, itemKeys]);

	return (
		<Virtualizer className="git-diff-scroll bg-background min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
			<div ref={contentRef}>
				{header}
				{items.map((item) => (
					<section
						key={item.key}
						data-diff-key={item.key}
						ref={(el) => {
							if (el) sections.current.set(item.key, el);
							else sections.current.delete(item.key);
						}}
						className="group/section border-b border-border"
					>
						{renderItem(item, { active: item.key === activeKey, near: near.has(item.key) })}
					</section>
				))}
			</div>
		</Virtualizer>
	);
}
