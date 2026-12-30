import {
	type JSX,
	type ReactNode,
	type RefObject,
	createContext,
	useContext,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

/**
 * 左右按钮组之间至少要留出的空隙。页头行本身有 8px 的 flex gap，
 * 小于这个值就说明两边的按钮要贴上了。标题可以先被截断，不占这份宽度。
 */
export const HEADER_CROWD_ENTER_GAP = 12;

/**
 * 恢复展开后至少要留出这么多空隙才重新摊开。
 * 比进入阈值宽一截，避免宽度在临界点上来回闪。
 */
export const HEADER_CROWD_EXIT_GAP = 28;

/**
 * 左侧是标签（独立模式）时，标签与右侧按钮之间至少留出的空余，约一个标签宽。
 * 标签比右上角的按钮要紧：不等到快碰上，空间一紧张就先把右侧收起，加标签、拖标签都有余地。
 */
export const HEADER_TABS_RESERVE = 80;

const HeaderCrowdingContext = createContext(false);

/**
 * 右侧：页头放不下整排按钮，该收进「更多」。左侧：右侧收起后仍放不下，该收起次要文字。
 * 不在页头里时（测试、自定义主题）为 false。
 */
export function useHeaderCrowded(): boolean {
	return useContext(HeaderCrowdingContext);
}

export function HeaderCrowdingProvider({
	crowded,
	children,
}: {
	readonly crowded: boolean;
	readonly children: ReactNode;
}): JSX.Element {
	return <HeaderCrowdingContext.Provider value={crowded}>{children}</HeaderCrowdingContext.Provider>;
}

export interface HeaderCrowdingMeasurement {
	readonly crowded: boolean;
	readonly containerWidth: number;
	/** 左侧不会被截断的部分（侧边栏、新会话），不含标题。 */
	readonly leftChromeWidth: number;
	readonly currentRightWidth: number;
	/** 上一次展开时右侧的宽度。挤窄之后右侧变短，不能拿变短后的宽度来决定要不要展开。 */
	readonly expandedRightWidth: number;
}

/**
 * 只在左侧固定按钮和右侧按钮组放不下时收起。
 * 标题在中间，宽了会被截断，不能因为它把空隙占满就把按钮收进菜单。
 */
export function nextHeaderCrowded(input: HeaderCrowdingMeasurement): {
	readonly crowded: boolean;
	readonly expandedRightWidth: number;
} {
	if (input.containerWidth <= 0 || input.currentRightWidth <= 0) {
		return { crowded: input.crowded, expandedRightWidth: input.expandedRightWidth };
	}
	const fits = (rightWidth: number, gap: number): boolean =>
		input.leftChromeWidth + rightWidth + gap <= input.containerWidth;
	if (!input.crowded) {
		return {
			crowded: !fits(input.currentRightWidth, HEADER_CROWD_ENTER_GAP),
			expandedRightWidth: input.currentRightWidth,
		};
	}
	return {
		crowded: !fits(input.expandedRightWidth, HEADER_CROWD_EXIT_GAP),
		expandedRightWidth: input.expandedRightWidth,
	};
}

/**
 * 左侧标题会伸缩，只有 `flex-shrink: 0` 的按钮才算会和右侧打架的宽度。
 * 能滚动、能收起的内容（独立模式的标签）自己报出完整显示要多宽（`data-header-demand`），放不下就让右侧先收。
 */
export function leftHeaderChromeWidth(left: HTMLElement): number {
	let width = 0;
	for (const node of left.children) {
		if (!(node instanceof HTMLElement)) continue;
		const demand = Number(node.dataset.headerDemand);
		if (demand > 0) {
			width += demand;
			continue;
		}
		const style = getComputedStyle(node);
		if (style.flexShrink !== "0") continue;
		width += node.offsetWidth + (Number.parseFloat(style.marginLeft) || 0) + (Number.parseFloat(style.marginRight) || 0);
	}
	return width;
}

/**
 * 盯着页头：会话列窄到左侧按钮和右侧按钮组放不下时，才把右侧收进「更多」。
 * 标题再长也先截断，宽屏两边没碰上就保持原来的一排按钮。
 * 测量放在布局提交后，挤窄的状态在绘制前就定下来，不会闪一帧重叠。
 */
export function useHeaderCrowding(): {
	/** 右侧该收进「更多」。 */
	readonly crowded: boolean;
	/** 右侧收起后，左侧的标签还是放不下。 */
	readonly leftCrowded: boolean;
	readonly leftRef: RefObject<HTMLDivElement | null>;
	readonly rightRef: RefObject<HTMLDivElement | null>;
} {
	const leftRef = useRef<HTMLDivElement>(null);
	const rightRef = useRef<HTMLDivElement>(null);
	const [crowded, setCrowded] = useState(false);
	const [leftCrowded, setLeftCrowded] = useState(false);
	const crowdedRef = useRef(false);
	const expandedRightWidth = useRef(0);

	useLayoutEffect(() => {
		const left = leftRef.current;
		const right = rightRef.current;
		if (!left || !right) return;

		const measure = (): void => {
			const leftEl = leftRef.current;
			const rightEl = rightRef.current;
			const container = leftEl?.parentElement;
			if (!leftEl || !rightEl || !container) return;
			const leftChromeWidth = leftHeaderChromeWidth(leftEl);
			const hasTabs = Array.from(leftEl.children).some((node) => node.hasAttribute("data-header-demand"));
			const rightCollapsed = crowdedRef.current;
			const next = nextHeaderCrowded({
				crowded: crowdedRef.current,
				containerWidth: container.clientWidth,
				leftChromeWidth: leftChromeWidth + (hasTabs ? HEADER_TABS_RESERVE : 0),
				currentRightWidth: rightEl.offsetWidth,
				expandedRightWidth: expandedRightWidth.current,
			});
			expandedRightWidth.current = next.expandedRightWidth;
			// 右侧刚要收起时量到的还是展开的宽度，等它收完（尺寸变化会再量一次）再判断左侧。
			setLeftCrowded((current) => {
				if (!hasTabs || !rightCollapsed || !next.crowded) return false;
				const gap = current ? HEADER_CROWD_EXIT_GAP : HEADER_CROWD_ENTER_GAP;
				return leftChromeWidth + rightEl.offsetWidth + gap > container.clientWidth;
			});
			if (next.crowded === crowdedRef.current) return;
			crowdedRef.current = next.crowded;
			setCrowded(next.crowded);
		};

		measure();
		if (typeof ResizeObserver === "undefined") return;
		let frameId: number | null = null;
		const schedule = (): void => {
			if (frameId !== null) return;
			frameId = requestAnimationFrame(() => {
				frameId = null;
				measure();
			});
		};
		const observer = new ResizeObserver(schedule);
		observer.observe(left);
		observer.observe(right);
		if (left.parentElement) observer.observe(left.parentElement);
		// 左侧占满时，内容换了（分栏切到独立模式、加了标签）尺寸也不变，ResizeObserver 不会回调，要另外盯内容。
		const content = new MutationObserver(schedule);
		content.observe(left, { attributeFilter: ["data-header-demand"], childList: true, subtree: true });
		return () => {
			observer.disconnect();
			content.disconnect();
			if (frameId !== null) cancelAnimationFrame(frameId);
		};
	}, []);

	return { crowded, leftCrowded, leftRef, rightRef };
}
